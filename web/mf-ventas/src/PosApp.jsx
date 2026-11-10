import React, { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { colaDisponible, encolarVentaOffline, obtenerVentasPendientes, eliminarVentaSincronizada, registrarIntentoFallido } from "./offlineQueue";
import { gql, ErrorDeRed, CATALOGO, REGISTRAR_VENTA, ESTADO_SAGA, PRECIOS_REFERENCIA } from "./api";
import { crearCircuitoSincronizacion } from "./circuitoSincronizacion.mjs";

const INTERVALO_SINCRONIZACION_MS = 3000;

const FINALES = ["CONFIRMADA", "COMPENSADA", "RECHAZADA"];
const COLOR_ESTADO = { SINCRONIZANDO: "#1565c0", CONFIRMADA: "#2e7d32", COMPENSADA: "#ef6c00", RECHAZADA: "#c62828" };
const hoy = () => new Date().toISOString().slice(0, 10);
const vendible = (p) => p.lotes.filter((l) => l.fechaVencimiento >= hoy()).reduce((s, l) => s + l.stockDisponible, 0);
const dinero = (n) => `$${n.toFixed(2)}`;

/**
 * Punto de Venta (CU-01: registrar venta offline).
 *
 * Flujo: cobrar → la venta se guarda en IndexedDB → se envía al gateway con su
 * Idempotency-Key → se sigue la saga hasta CONFIRMADA, COMPENSADA o RECHAZADA.
 * Sin conexión, la venta espera en la cola y se sincroniza sola al volver la red.
 */
export default function PosApp() {
  const [catalogo, setCatalogo] = useState([]);
  const [errorCatalogo, setErrorCatalogo] = useState(null);
  const [carrito, setCarrito] = useState([]);
  const [matricula, setMatricula] = useState("");
  const [pendientes, setPendientes] = useState([]);
  const [seguimiento, setSeguimiento] = useState([]);
  const [mensaje, setMensaje] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const sincronizando = useRef(false);
  const circuito = useRef(crearCircuitoSincronizacion());
  const [estadoCircuito, setEstadoCircuito] = useState(circuito.current.instantanea());

  const cargarCatalogo = useCallback(async () => {
    try {
      const { productos } = await gql(CATALOGO);
      setCatalogo(productos);
      setErrorCatalogo(null);
    } catch (e) {
      setErrorCatalogo(e.message);
    }
  }, []);

  const refrescarPendientes = useCallback(async () => {
    try { setPendientes(await obtenerVentasPendientes()); } catch { /* IndexedDB no disponible */ }
  }, []);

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
            k: v.idempotencyKey, items: v.items, total: v.total, m: v.medicoMatricula || null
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
    refrescarPendientes().then(sincronizar);
    const alConectar = () => { setOnline(true); sincronizar(); cargarCatalogo(); };
    const alDesconectar = () => setOnline(false);
    window.addEventListener("online", alConectar);
    window.addEventListener("offline", alDesconectar);
    return () => { window.removeEventListener("online", alConectar); window.removeEventListener("offline", alDesconectar); };
  }, [cargarCatalogo, refrescarPendientes, sincronizar]);

  // Seguimiento de las sagas en curso hasta su estado final.
  useEffect(() => {
    const enCurso = seguimiento.filter((s) => !FINALES.includes(s.estado));
    if (enCurso.length === 0) return undefined;
    const t = setInterval(async () => {
      for (const s of enCurso) {
        try {
          const { venta, sagaVenta } = await gql(ESTADO_SAGA, { id: s.id });
          setSeguimiento((lista) => lista.map((x) => x.id === s.id ? { ...x, estado: venta.estado, motivo: venta.motivo, pasos: sagaVenta?.historial } : x));
          if (FINALES.includes(venta.estado)) cargarCatalogo();
        } catch { /* se reintenta en el próximo ciclo */ }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [seguimiento, cargarCatalogo]);

  const agregar = (p) => setCarrito((c) => {
    const existente = c.find((it) => it.productoId === p.id);
    if (existente) return c.map((it) => it.productoId === p.id ? { ...it, cantidad: it.cantidad + 1 } : it);
    return [...c, { productoId: p.id, descripcion: p.nombreComercial, cantidad: 1,
      precioUnitario: PRECIOS_REFERENCIA[p.codigoBarras] ?? 5, requiereReceta: p.requiereReceta }];
  });
  const actualizar = (id, campo, valor) => setCarrito((c) => c.map((it) => it.productoId === id ? { ...it, [campo]: valor } : it)
    .filter((it) => it.cantidad > 0));

  const total = Math.round(carrito.reduce((s, it) => s + it.cantidad * it.precioUnitario, 0) * 100) / 100;
  const exigeReceta = carrito.some((it) => it.requiereReceta);

  const cobrar = async () => {
    if (carrito.length === 0) return;
    if (exigeReceta && !matricula.trim()) {
      setMensaje({ tipo: "error", texto: "Hay medicamentos con receta: ingrese la matrícula del médico." });
      return;
    }
    const venta = {
      idempotencyKey: uuidv4(),
      fecha: new Date().toISOString(),
      items: carrito.map(({ productoId, descripcion, cantidad, precioUnitario }) =>
        ({ productoId, descripcion, cantidad: Number(cantidad), precioUnitario: Number(precioUnitario) })),
      total,
      medicoMatricula: exigeReceta ? matricula.trim() : null
    };
    setCarrito([]);
    setMatricula("");

    if (!colaDisponible()) {
      // Sin IndexedDB no hay cola local: se envía directamente y, si falla, se avisa.
      try {
        const { registrarVentaOffline: r } = await gql(REGISTRAR_VENTA, {
          k: venta.idempotencyKey, items: venta.items, total: venta.total, m: venta.medicoMatricula
        });
        setSeguimiento((s) => [{ id: r.id, ticket: r.numeroTicket, total: venta.total, estado: r.estado }, ...s]);
        setMensaje({ tipo: "ok", texto: "Venta enviada (este navegador no permite la cola offline)." });
      } catch (e) {
        setMensaje({ tipo: "error", texto: `No se pudo registrar la venta y este navegador no tiene cola offline: ${e.message}` });
      }
      return;
    }

    await encolarVentaOffline(venta);
    setMensaje({ tipo: "ok", texto: `Ticket guardado localmente (clave ${venta.idempotencyKey.slice(0, 8)}…).${online ? " Enviando…" : " Se enviará al recuperar la conexión."}` });
    await refrescarPendientes();
    if (navigator.onLine) sincronizar();
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 1fr) minmax(300px, 1fr)", gap: 20 }}>
      <section>
        <h3 style={{ marginTop: 0 }}>Catálogo</h3>
        {errorCatalogo && <p style={{ color: "#c62828" }}>No se pudo cargar el catálogo: {errorCatalogo}</p>}
        <div style={{ display: "grid", gap: 6 }}>
          {catalogo.map((p) => {
            const disp = vendible(p);
            return (
              <button key={p.id} onClick={() => agregar(p)} disabled={disp === 0}
                style={{ textAlign: "left", padding: "8px 10px", border: "1px solid #ddd", borderRadius: 6, background: disp ? "white" : "#f5f5f5", cursor: disp ? "pointer" : "not-allowed" }}>
                <strong>{p.nombreComercial}</strong>{p.requiereReceta && " · receta"}
                <span style={{ float: "right", color: disp ? "#555" : "#c62828" }}>{disp ? `${disp} vendibles` : "sin stock vigente"}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <h3 style={{ marginTop: 0 }}>Ticket</h3>
        {carrito.length === 0 && <p style={{ color: "#777" }}>Seleccione productos del catálogo.</p>}
        {carrito.map((it) => (
          <div key={it.productoId} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
            <span style={{ flex: 1 }}>{it.descripcion}</span>
            <input type="number" min="0" value={it.cantidad} aria-label="cantidad" style={{ width: 55 }}
              onChange={(e) => actualizar(it.productoId, "cantidad", Number(e.target.value))} />
            <input type="number" min="0" step="0.1" value={it.precioUnitario} aria-label="precio" style={{ width: 70 }}
              onChange={(e) => actualizar(it.productoId, "precioUnitario", Number(e.target.value))} />
          </div>
        ))}
        {exigeReceta && (
          <input placeholder="Matrícula del médico (receta)" value={matricula} onChange={(e) => setMatricula(e.target.value)}
            style={{ width: "100%", padding: 6, marginBottom: 8, boxSizing: "border-box" }} />
        )}
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <strong style={{ flex: 1 }}>Total: {dinero(total)}</strong>
          <button onClick={cobrar} disabled={carrito.length === 0}
            style={{ padding: "10px 18px", background: "#2e7d32", color: "white", border: "none", borderRadius: 4, cursor: "pointer" }}>
            Cobrar
          </button>
          <button onClick={() => sincronizar(true)} title="Fuerza un intento aunque el circuito esté abierto"
            style={{ padding: "10px 14px", background: "#1565c0", color: "white", border: "none", borderRadius: 4, cursor: "pointer" }}>
            Sincronizar ({pendientes.length})
          </button>
        </div>

        {estadoCircuito.estado !== "CERRADO" && (
          <p role="status" style={{ padding: 8, borderRadius: 4, background: "#fff3e0", color: "#e65100", fontSize: 13 }}>
            {estadoCircuito.estado === "ABIERTO"
              ? `⚡ Servidor no disponible: circuito abierto tras ${estadoCircuito.fallos} fallo(s). Reintento automático en ${Math.ceil(estadoCircuito.reintentoEnMs / 1000)} s.`
              : "⚡ Probando la conexión con el servidor (circuito semiabierto)…"}
            {estadoCircuito.ultimoError && <><br /><small>{estadoCircuito.ultimoError}</small></>}
          </p>
        )}

        {mensaje && (
          <p style={{ padding: 8, borderRadius: 4, background: mensaje.tipo === "error" ? "#ffebee" : "#e8f5e9" }}>{mensaje.texto}</p>
        )}

        {pendientes.length > 0 && (
          <p style={{ fontSize: 13, color: "#ef6c00" }}>
            {pendientes.length} venta(s) en cola offline{pendientes[0].ultimoError ? ` · último error: ${pendientes[0].ultimoError}` : ""}
          </p>
        )}

        {seguimiento.length > 0 && <h4>Ventas enviadas</h4>}
        {seguimiento.map((s) => (
          <div key={s.id} style={{ borderLeft: `4px solid ${COLOR_ESTADO[s.estado] || "#999"}`, padding: "4px 10px", marginBottom: 6 }}>
            <strong>{s.ticket}</strong> · {dinero(s.total)} · <span style={{ color: COLOR_ESTADO[s.estado] }}>{s.estado}</span>
            {s.motivo && <div style={{ fontSize: 12, color: "#555" }}>{s.motivo}</div>}
            {s.pasos && <div style={{ fontSize: 11, color: "#777" }}>{s.pasos.map((p) => `${p.paso}${p.resultado === "FALLO" ? "✗" : "✓"}`).join(" → ")}</div>}
          </div>
        ))}
      </section>
    </div>
  );
}
