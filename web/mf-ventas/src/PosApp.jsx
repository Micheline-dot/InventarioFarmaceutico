import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { colaDisponible, encolarVentaOffline, obtenerVentasPendientes, eliminarVentaSincronizada, registrarIntentoFallido } from "./offlineQueue";
import { gql, ErrorDeRed, CATALOGO, REGISTRAR_VENTA, ESTADO_SAGA, VENTAS_RECIENTES, PRECIOS_REFERENCIA } from "./api";
import { crearCircuitoSincronizacion } from "./circuitoSincronizacion.mjs";
import { filtrarCatalogo, paginar, stockVendible } from "./catalogo.mjs";
import { cargarImagenes, eliminarImagen, guardarImagen, prepararImagen } from "./imagenesProducto";
import { ESTILOS_POS, ESTILOS_COBRO, COLOR_ESTADO, dinero } from "./estilos";
import { ICONO_FORMA, NOMBRE_FORMA } from "./cobro.mjs";
import VentanaCobro from "./components/VentanaCobro";
import CajaDelDia from "./components/CajaDelDia";
import TarjetaProducto, { FotoProducto } from "./components/TarjetaProducto";
import DetalleVenta from "./components/DetalleVenta";

const INTERVALO_SINCRONIZACION_MS = 3000;
const FINALES = ["CONFIRMADA", "COMPENSADA", "RECHAZADA"];

/**
 * Punto de Venta (CU-01: registrar venta offline).
 *
 * Catálogo en cuadrícula de 5 × 5 con búsqueda por nombre, principio activo,
 * código de barras o número de lote, y foto por producto.
 * Flujo: cobrar → la venta se guarda en IndexedDB → se envía al gateway con su
 * Idempotency-Key → se sigue la saga hasta CONFIRMADA, COMPENSADA o RECHAZADA.
 * Sin conexión, la venta espera en la cola y se sincroniza sola al volver la red.
 */
export default function PosApp() {
  const [catalogo, setCatalogo] = useState([]);
  const [errorCatalogo, setErrorCatalogo] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(1);
  const [imagenes, setImagenes] = useState({});
  const [carrito, setCarrito] = useState([]);
  const [matricula, setMatricula] = useState("");
  const [pendientes, setPendientes] = useState([]);
  const [seguimiento, setSeguimiento] = useState([]);
  const [ventas, setVentas] = useState([]);
  const [pestana, setPestana] = useState("ticket");
  const [ventaAbierta, setVentaAbierta] = useState(null);
  const [mensaje, setMensaje] = useState(null);
  const [cobrando, setCobrando] = useState(false);
  const [versionCaja, setVersionCaja] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const sincronizando = useRef(false);
  const circuito = useRef(crearCircuitoSincronizacion());
  const [estadoCircuito, setEstadoCircuito] = useState(circuito.current.instantanea());
  const campoBusqueda = useRef(null);

  // ── Datos ──────────────────────────────────────────────────────────────
  const cargarCatalogo = useCallback(async () => {
    try {
      const { productos } = await gql(CATALOGO);
      setCatalogo(productos);
      setErrorCatalogo(null);
    } catch (e) {
      setErrorCatalogo(e.message);
    }
  }, []);

  const cargarVentas = useCallback(async () => {
    try {
      const { ventas: lista } = await gql(VENTAS_RECIENTES);
      setVentas([...lista].sort((a, b) => b.fechaEmision.localeCompare(a.fechaEmision)).slice(0, 50));
    } catch { /* sin conexión: se muestran las de la sesión */ }
  }, []);

  const refrescarPendientes = useCallback(async () => {
    try { setPendientes(await obtenerVentasPendientes()); } catch { /* IndexedDB no disponible */ }
  }, []);

  useEffect(() => {
    cargarImagenes().then(setImagenes).catch(() => setImagenes({}));
  }, []);

  // ── Sincronización de la cola offline (con Circuit Breaker, ADR-009) ──
  /**
   * Envía las ventas de la cola. Una venta solo sale de la cola cuando el
   * servidor la aceptó. Con el circuito abierto no se intenta (salvo que el
   * cajero lo fuerce con el botón), para no martillar un gateway caído.
   */
  const sincronizar = useCallback(async (forzado = false) => {
    if (sincronizando.current) return;
    if (!colaDisponible()) return;
    const c = circuito.current;
    if (!c.puedeIntentar() && forzado !== true) {
      setEstadoCircuito(c.instantanea());
      return;
    }
    sincronizando.current = true;
    try {
      for (const v of await obtenerVentasPendientes()) {
        try {
          const { registrarVentaOffline: r } = await gql(REGISTRAR_VENTA, {
            k: v.idempotencyKey, items: v.items, total: v.total, m: v.medicoMatricula || null, p: v.pagos ?? null
          });
          c.registrarExito();
          await eliminarVentaSincronizada(v.idempotencyKey);
          setSeguimiento((s) => s.some((x) => x.id === r.id) ? s : [{ id: r.id, ticket: r.numeroTicket, total: v.total, estado: r.estado }, ...s]);
        } catch (e) {
          if (e instanceof ErrorDeRed) {
            // Sin red o gateway caído: queda en la cola, suma un fallo al
            // circuito y no tiene sentido intentar el resto ahora.
            c.registrarFallo(e);
            await registrarIntentoFallido(v, e.message);
            break;
          }
          // Rechazo definitivo del servidor (regla de negocio): hay conexión,
          // pero reintentar no lo arreglaría. Sale de la cola y se avisa.
          c.registrarExito();
          await eliminarVentaSincronizada(v.idempotencyKey);
          setMensaje({ tipo: "error", texto: `Venta rechazada por el servidor: ${e.message}` });
        }
      }
    } catch (e) {
      setMensaje({ tipo: "error", texto: `No se pudo leer la cola offline: ${e.message}` });
    } finally {
      sincronizando.current = false;
      setEstadoCircuito(c.instantanea());
      refrescarPendientes();
    }
  }, [refrescarPendientes]);

  // Sincronización automática: mientras haya ventas en cola se reintenta sola,
  // al ritmo que permita el circuito (no solo al volver el evento "online").
  const hayPendientes = pendientes.length > 0;
  useEffect(() => {
    if (!hayPendientes) return undefined;
    const t = setInterval(() => {
      setEstadoCircuito(circuito.current.instantanea());
      if (navigator.onLine) sincronizar();
    }, INTERVALO_SINCRONIZACION_MS);
    return () => clearInterval(t);
  }, [hayPendientes, sincronizar]);

  useEffect(() => {
    cargarCatalogo();
    cargarVentas();
    refrescarPendientes().then(() => sincronizar());
    const alConectar = () => { setOnline(true); sincronizar(); cargarCatalogo(); };
    const alDesconectar = () => setOnline(false);
    window.addEventListener("online", alConectar);
    window.addEventListener("offline", alDesconectar);
    return () => { window.removeEventListener("online", alConectar); window.removeEventListener("offline", alDesconectar); };
  }, [cargarCatalogo, cargarVentas, refrescarPendientes, sincronizar]);

  // Seguimiento de las sagas en curso hasta su estado final.
  useEffect(() => {
    const enCurso = seguimiento.filter((s) => !FINALES.includes(s.estado));
    if (enCurso.length === 0) return undefined;
    const t = setInterval(async () => {
      for (const s of enCurso) {
        try {
          const { venta, sagaVenta } = await gql(ESTADO_SAGA, { id: s.id });
          setSeguimiento((lista) => lista.map((x) => x.id === s.id ? { ...x, estado: venta.estado, motivo: venta.motivo, pasos: sagaVenta?.historial } : x));
          if (FINALES.includes(venta.estado)) { cargarCatalogo(); cargarVentas(); setVersionCaja((n) => n + 1); }
        } catch { /* se reintenta en el próximo ciclo */ }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [seguimiento, cargarCatalogo, cargarVentas]);

  // ── Catálogo: búsqueda, página, fotos ─────────────────────────────────
  const resultados = useMemo(() => filtrarCatalogo(catalogo, busqueda), [catalogo, busqueda]);
  const vista = paginar(resultados, pagina);
  useEffect(() => { setPagina(1); }, [busqueda]);

  const cargarImagen = async (producto, archivo) => {
    try {
      const dataUrl = await prepararImagen(archivo);
      await guardarImagen(producto.id, dataUrl);
      setImagenes((m) => ({ ...m, [producto.id]: dataUrl }));
    } catch (e) {
      setMensaje({ tipo: "error", texto: `No se pudo guardar la foto de ${producto.nombreComercial}: ${e.message}` });
    }
  };
  const quitarImagen = async (producto) => {
    await eliminarImagen(producto.id).catch(() => {});
    setImagenes((m) => { const n = { ...m }; delete n[producto.id]; return n; });
  };

  // ── Ticket ─────────────────────────────────────────────────────────────
  const agregar = (p) => {
    const disponible = stockVendible(p);
    setCarrito((c) => {
      const existente = c.find((it) => it.productoId === p.id);
      if (existente) {
        if (existente.cantidad >= disponible) return c;
        return c.map((it) => it.productoId === p.id ? { ...it, cantidad: it.cantidad + 1 } : it);
      }
      return [...c, { productoId: p.id, descripcion: p.nombreComercial, cantidad: 1, disponible,
        precioUnitario: PRECIOS_REFERENCIA[p.codigoBarras] ?? 5, requiereReceta: p.requiereReceta, producto: p }];
    });
  };
  const actualizar = (id, campo, valor) => setCarrito((c) => c.map((it) => it.productoId === id ? { ...it, [campo]: valor } : it)
    .filter((it) => it.cantidad > 0));
  const enTicket = (id) => carrito.find((it) => it.productoId === id)?.cantidad ?? 0;

  const alBuscarEnter = (e) => {
    // Enter agrega el primer resultado: sirve también con lector de código de barras.
    if (e.key !== "Enter" || resultados.length === 0) return;
    const primero = resultados.find((r) => stockVendible(r.producto) > 0);
    if (primero) { agregar(primero.producto); setBusqueda(""); }
  };

  const total = Math.round(carrito.reduce((s, it) => s + it.cantidad * it.precioUnitario, 0) * 100) / 100;
  const unidades = carrito.reduce((s, it) => s + it.cantidad, 0);
  const exigeReceta = carrito.some((it) => it.requiereReceta);

  /** Abre la ventana de cobro (efectivo, QR o mixto) tras validar el ticket. */
  const cobrar = () => {
    if (carrito.length === 0) return;
    if (exigeReceta && !matricula.trim()) {
      setMensaje({ tipo: "error", texto: "Hay medicamentos con receta: ingrese la matrícula del médico." });
      return;
    }
    setCobrando(true);
  };

  /** Cobro confirmado: la venta viaja con sus pagos (también offline). */
  const registrarCobro = async ({ pagos, cambio }) => {
    setCobrando(false);
    const venta = {
      idempotencyKey: uuidv4(),
      fecha: new Date().toISOString(),
      items: carrito.map(({ productoId, descripcion, cantidad, precioUnitario }) =>
        ({ productoId, descripcion, cantidad: Number(cantidad), precioUnitario: Number(precioUnitario) })),
      total,
      medicoMatricula: exigeReceta ? matricula.trim() : null,
      pagos
    };
    const textoCambio = cambio > 0 ? ` Cambio: ${dinero(cambio)}.` : "";
    setCarrito([]);
    setMatricula("");
    campoBusqueda.current?.focus();

    if (!colaDisponible()) {
      // Sin IndexedDB no hay cola local: se envía directamente y, si falla, se avisa.
      try {
        const { registrarVentaOffline: r } = await gql(REGISTRAR_VENTA, {
          k: venta.idempotencyKey, items: venta.items, total: venta.total, m: venta.medicoMatricula, p: venta.pagos
        });
        setSeguimiento((s) => [{ id: r.id, ticket: r.numeroTicket, total: venta.total, estado: r.estado }, ...s]);
        setMensaje({ tipo: "ok", texto: `Venta enviada (este navegador no permite la cola offline).${textoCambio}` });
      } catch (e) {
        setMensaje({ tipo: "error", texto: `No se pudo registrar la venta y este navegador no tiene cola offline: ${e.message}` });
      }
      return;
    }

    await encolarVentaOffline(venta);
    setMensaje({ tipo: "ok", texto: `Cobro registrado (${NOMBRE_FORMA[pagos.length > 1 ? "MIXTO" : pagos[0].medio]}).${textoCambio}${online ? " Enviando…" : " Se enviará al recuperar la conexión."}` });
    await refrescarPendientes();
    if (navigator.onLine) sincronizar();
  };

  // ── Vista ─────────────────────────────────────────────────────────────
  return (
    <div className="pos">
      <style>{ESTILOS_POS + ESTILOS_COBRO}</style>

      <section>
        <div className="pos-busqueda">
          <input ref={campoBusqueda} type="search" autoFocus value={busqueda}
            placeholder="Buscar medicamento por nombre, principio activo, código o N° de lote…"
            aria-label="Buscar medicamento" onChange={(e) => setBusqueda(e.target.value)} onKeyDown={alBuscarEnter} />
          <span className="pos-resumen">{resultados.length} de {catalogo.length} productos</span>
        </div>

        {errorCatalogo && <p className="pos-aviso" style={{ background: "#ffebee", color: "var(--rojo)" }}>No se pudo cargar el catálogo: {errorCatalogo}</p>}

        <div className="pos-grilla">
          {vista.elementos.map(({ producto, loteCoincidente }) => (
            <TarjetaProducto key={producto.id} producto={producto} loteCoincidente={loteCoincidente}
              imagen={imagenes[producto.id]} enTicket={enTicket(producto.id)}
              onAgregar={agregar} onCargarImagen={cargarImagen} onQuitarImagen={quitarImagen} />
          ))}
          {vista.elementos.length === 0 && !errorCatalogo && (
            <div className="pos-vacio">{catalogo.length === 0 ? "Cargando catálogo…" : `Ningún medicamento coincide con «${busqueda}».`}</div>
          )}
        </div>

        {vista.totalPaginas > 1 && (
          <div className="pos-paginador">
            <button type="button" disabled={vista.pagina === 1} onClick={() => setPagina(vista.pagina - 1)}>‹ Anterior</button>
            <span>Página {vista.pagina} de {vista.totalPaginas}</span>
            <button type="button" disabled={vista.pagina === vista.totalPaginas} onClick={() => setPagina(vista.pagina + 1)}>Siguiente ›</button>
          </div>
        )}
      </section>

      <aside className="pos-panel">
        <div className="pos-pestanas" role="tablist">
          <button type="button" role="tab" aria-selected={pestana === "ticket"} className={pestana === "ticket" ? "activa" : ""}
            onClick={() => setPestana("ticket")}>🧾 Ticket{unidades ? ` (${unidades})` : ""}</button>
          <button type="button" role="tab" aria-selected={pestana === "ventas"} className={pestana === "ventas" ? "activa" : ""}
            onClick={() => { setPestana("ventas"); cargarVentas(); }}>📋 Ventas</button>
          <button type="button" role="tab" aria-selected={pestana === "caja"} className={pestana === "caja" ? "activa" : ""}
            onClick={() => { setPestana("caja"); setVersionCaja((n) => n + 1); }}>📊 Caja</button>
        </div>

        {pestana === "ticket" && (
          <>
            {carrito.length === 0 && <p className="pos-sub">Toque un producto o búsquelo y presione Enter.</p>}
            {carrito.map((it) => (
              <div key={it.productoId} className="pos-linea">
                <FotoProducto mini producto={it.producto} imagen={imagenes[it.productoId]} />
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>{it.descripcion}</div>
                  <div className="pos-contador">
                    <button type="button" aria-label="Quitar uno" onClick={() => actualizar(it.productoId, "cantidad", it.cantidad - 1)}>−</button>
                    <span style={{ minWidth: 22, textAlign: "center" }}>{it.cantidad}</span>
                    <button type="button" aria-label="Agregar uno" disabled={it.cantidad >= it.disponible}
                      onClick={() => actualizar(it.productoId, "cantidad", it.cantidad + 1)}>+</button>
                    <span className="pos-sub">×</span>
                    <input type="number" min="0" step="0.1" value={it.precioUnitario} aria-label="precio unitario"
                      onChange={(e) => actualizar(it.productoId, "precioUnitario", Number(e.target.value))} />
                  </div>
                </div>
                <strong>{dinero(it.cantidad * it.precioUnitario)}</strong>
              </div>
            ))}

            {exigeReceta && (
              <input placeholder="Matrícula del médico (receta)" value={matricula} onChange={(e) => setMatricula(e.target.value)}
                style={{ width: "100%", padding: 8, marginTop: 10, boxSizing: "border-box", border: "1px solid #cbd5e1", borderRadius: 8 }} />
            )}

            <div className="pos-total"><span>Total</span><span>{dinero(total)}</span></div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="pos-boton" style={{ flex: 1, background: "var(--verde)" }} onClick={cobrar} disabled={carrito.length === 0}>
                Cobrar {total > 0 ? dinero(total) : ""}
              </button>
              <button type="button" className="pos-boton" style={{ background: "var(--azul)" }} onClick={() => sincronizar(true)}
                title="Fuerza un intento aunque el circuito esté abierto">
                ⟳ {pendientes.length}
              </button>
            </div>

            {mensaje && (
              <p className="pos-aviso" style={{ background: mensaje.tipo === "error" ? "#ffebee" : "#e8f5e9" }}>{mensaje.texto}</p>
            )}
            {estadoCircuito.estado !== "CERRADO" && (
              <p role="status" className="pos-aviso" style={{ background: "#fff3e0", color: "#e65100" }}>
                {estadoCircuito.estado === "ABIERTO"
                  ? `⚡ Servidor no disponible: circuito abierto tras ${estadoCircuito.fallos} fallo(s). Reintento automático en ${Math.ceil(estadoCircuito.reintentoEnMs / 1000)} s.`
                  : "⚡ Probando la conexión con el servidor (circuito semiabierto)…"}
                {estadoCircuito.ultimoError && <><br /><small>{estadoCircuito.ultimoError}</small></>}
              </p>
            )}
            {pendientes.length > 0 && (
              <p className="pos-sub" style={{ color: "var(--naranja)" }}>
                {pendientes.length} venta(s) en cola offline{pendientes[0].ultimoError ? ` · último error: ${pendientes[0].ultimoError}` : ""}
              </p>
            )}

            {seguimiento.length > 0 && <h4 style={{ margin: "14px 0 8px" }}>Ventas de esta sesión</h4>}
            {seguimiento.slice(0, 5).map((s) => (
              <button type="button" key={s.id} className="pos-venta" style={{ borderLeftColor: COLOR_ESTADO[s.estado] || "#999" }}
                onClick={() => setVentaAbierta(s.id)} title="Ver detalle de la venta">
                <strong>{s.ticket}</strong> · {dinero(s.total)} · <span style={{ color: COLOR_ESTADO[s.estado] }}>{s.estado}</span>
                {s.pasos && <div className="pos-sub" style={{ fontSize: 11 }}>{s.pasos.map((p) => `${p.paso}${p.resultado === "FALLO" ? "✗" : "✓"}`).join(" → ")}</div>}
              </button>
            ))}
          </>
        )}

        {pestana === "caja" && <CajaDelDia refrescar={versionCaja} />}

        {pestana === "ventas" && (
          <>
            {ventas.length === 0 && <p className="pos-sub">No hay ventas registradas (o el servidor no responde).</p>}
            {ventas.map((v) => (
              <button type="button" key={v.id} className="pos-venta" style={{ borderLeftColor: COLOR_ESTADO[v.estado] || "#999" }}
                onClick={() => setVentaAbierta(v.id)} title="Ver detalle de la venta">
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <strong>{v.numeroTicket}</strong><strong>{dinero(v.total)}</strong>
                </div>
                <div className="pos-sub">
                  {new Date(v.fechaEmision).toLocaleString("es-BO", { dateStyle: "short", timeStyle: "short" })} ·{" "}
                  {v.items.reduce((s, i) => s + i.cantidad, 0)} u. · <span title={NOMBRE_FORMA[v.formaPago]}>{ICONO_FORMA[v.formaPago]}</span> · <span style={{ color: COLOR_ESTADO[v.estado] }}>{v.estado}</span>
                </div>
              </button>
            ))}
          </>
        )}
      </aside>

      {cobrando && <VentanaCobro total={total} onConfirmar={registrarCobro} onCancelar={() => setCobrando(false)} />}
      {ventaAbierta && <DetalleVenta ventaId={ventaAbierta} imagenes={imagenes} onCerrar={() => setVentaAbierta(null)} />}
    </div>
  );
}
