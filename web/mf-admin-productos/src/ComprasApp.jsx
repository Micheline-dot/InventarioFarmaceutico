import React, { useCallback, useEffect, useMemo, useState } from "react";

// Módulo de Compras (plan de acción, Bloque C): órdenes de reposición y
// proveedores. Todo pasa por el gateway federado; nada está simulado.
const GATEWAY = (typeof window !== "undefined" && window.FARMA_GATEWAY_URL) || "http://localhost:4000/graphql";

async function gql(query, variables = {}) {
  let res;
  try {
    res = await fetch(GATEWAY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, variables }) });
  } catch {
    throw new Error(`Sin conexión con el gateway (${GATEWAY})`);
  }
  const cuerpo = await res.json();
  if (cuerpo.errors) throw new Error(cuerpo.errors.map((e) => e.message).join("; "));
  return cuerpo.data;
}

const CAMPOS_ORDEN = `id proveedorId proveedorNombre estado fechaEmision montoTotal ventaOrigenId ultimoError motivoAnulacion
  confirmacionProveedor fechaRecepcion
  detalles { productoId cantidad costoUnitario subtotal producto { nombreComercial } }
  lotesRecibidos { productoId numeroLote fechaVencimiento cantidad producto { nombreComercial } }`;
const CAMPOS_PROVEEDOR = "id nombre nit contacto telefono email diasEntrega activo";

const Q_DATOS = `{
  ordenesCompra { ${CAMPOS_ORDEN} }
  proveedores { ${CAMPOS_PROVEEDOR} }
  estadoProveedor { estado fallosConsecutivos umbralFallos reabreEn ultimoError }
  productos { id nombreComercial concentracion }
}`;

const COLOR = { BORRADOR: "#1565c0", APROBADA: "#2e7d32", ENTREGADA: "#6a1b9a", ANULADA: "#757575" };
const ESTADOS = ["BORRADOR", "APROBADA", "ENTREGADA", "ANULADA"];
const bs = (n) => `Bs ${Number(n || 0).toFixed(2)}`;
const fecha = (iso) => (iso ? new Date(iso).toLocaleString("es-BO", { dateStyle: "short", timeStyle: "short" }) : "—");
const enUnAnio = () => new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);

const ESTILOS = `
.cmp { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2937; }
.cmp-tabs { display:flex; gap:4px; background:#f1f5f9; padding:4px; border-radius:10px; margin-bottom:14px; max-width:420px; }
.cmp-tabs button { flex:1; border:none; background:transparent; padding:9px; border-radius:8px; cursor:pointer; font-weight:600; color:#6b7280; }
.cmp-tabs button.on { background:#fff; color:#111827; box-shadow:0 1px 3px #0002; }
.cmp-chips { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:12px; }
.cmp-chips button { border:1px solid #e5e7eb; background:#fff; border-radius:999px; padding:5px 12px; cursor:pointer; font-size:13px; }
.cmp-chips button.on { background:#0d47a1; color:#fff; border-color:#0d47a1; }
.cmp-orden { border:1px solid #e5e7eb; border-left:5px solid; border-radius:10px; padding:12px 14px; margin-bottom:10px; background:#fff; }
.cmp-fila { display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; align-items:center; }
.cmp-sub { font-size:12.5px; color:#6b7280; }
.cmp-estado { display:inline-block; padding:2px 10px; border-radius:999px; color:#fff; font-size:12px; font-weight:700; }
.cmp-tabla { width:100%; border-collapse:collapse; font-size:13.5px; margin-top:8px; }
.cmp-tabla th { text-align:left; color:#6b7280; font-weight:600; font-size:12px; border-bottom:1px solid #e5e7eb; padding:5px 4px; }
.cmp-tabla td { border-bottom:1px solid #f1f5f9; padding:5px 4px; }
.cmp-tabla input, .cmp-form input, .cmp select { padding:6px 8px; border:1px solid #cbd5e1; border-radius:6px; font:inherit; }
.cmp-btn { padding:8px 14px; border:none; border-radius:8px; color:#fff; font-weight:600; cursor:pointer; }
.cmp-btn:disabled { opacity:.5; cursor:default; }
.cmp-btn.sec { background:#fff; color:#1f2937; border:1px solid #cbd5e1; }
.cmp-aviso { padding:8px 10px; border-radius:8px; font-size:13px; margin:8px 0; }
.cmp-form { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:8px; align-items:end; background:#f8fafc; padding:12px; border-radius:10px; margin-bottom:12px; }
.cmp-form label { display:flex; flex-direction:column; gap:3px; font-size:12px; color:#6b7280; }
`;

export default function ComprasApp() {
  const [pestana, setPestana] = useState("ordenes");
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);

  const cargar = useCallback(async () => {
    try {
      setDatos(await gql(Q_DATOS));
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  // El estado del circuito cambia solo (se reabre tras la espera): se refresca.
  useEffect(() => { const t = setInterval(cargar, 5000); return () => clearInterval(t); }, [cargar]);

  const ejecutar = async (accion, exito) => {
    setAviso(null);
    try {
      const r = await accion();
      if (exito) setAviso({ tipo: "ok", texto: typeof exito === "function" ? exito(r) : exito });
      await cargar();
      return r;
    } catch (e) {
      setAviso({ tipo: "error", texto: e.message });
      return null;
    }
  };

  if (error && !datos) {
    return <p className="cmp-aviso" style={{ background: "#ffebee", color: "#c62828" }}>No se pudo cargar Compras: {error}. ¿Está levantado el stack?</p>;
  }
  if (!datos) return <p>Cargando compras…</p>;

  return (
    <div className="cmp">
      <style>{ESTILOS}</style>
      <div className="cmp-fila" style={{ marginBottom: 6 }}>
        <div className="cmp-tabs" role="tablist">
          <button type="button" className={pestana === "ordenes" ? "on" : ""} onClick={() => setPestana("ordenes")}>🧾 Órdenes de compra</button>
          <button type="button" className={pestana === "proveedores" ? "on" : ""} onClick={() => setPestana("proveedores")}>🏭 Proveedores</button>
        </div>
        <EstadoCircuito c={datos.estadoProveedor} />
      </div>

      {aviso && (
        <p className="cmp-aviso" style={{ background: aviso.tipo === "error" ? "#ffebee" : "#e8f5e9", color: aviso.tipo === "error" ? "#c62828" : "#1b5e20" }}>
          {aviso.texto}
        </p>
      )}

      {pestana === "ordenes"
        ? <Ordenes datos={datos} ejecutar={ejecutar} />
        : <Proveedores proveedores={datos.proveedores} ejecutar={ejecutar} />}
    </div>
  );
}

function EstadoCircuito({ c }) {
  const color = c.estado === "CERRADO" ? "#2e7d32" : c.estado === "ABIERTO" ? "#c62828" : "#ef6c00";
  const texto = c.estado === "CERRADO"
    ? `Proveedor disponible (fallos seguidos: ${c.fallosConsecutivos}/${c.umbralFallos})`
    : c.estado === "ABIERTO"
      ? `Circuito ABIERTO: no se contacta al proveedor hasta las ${new Date(c.reabreEn).toLocaleTimeString("es-BO")}`
      : "Circuito SEMIABIERTO: el próximo intento es de prueba";
  return (
    <span title={c.ultimoError || ""} style={{ fontSize: 13, fontWeight: 600, color, display: "flex", alignItems: "center", gap: 6 }}>
      <span style={{ width: 10, height: 10, borderRadius: "50%", background: color, display: "inline-block" }} /> {texto}
    </span>
  );
}

function Ordenes({ datos, ejecutar }) {
  const [filtro, setFiltro] = useState("BORRADOR");
  const [nueva, setNueva] = useState(false);
  const ordenes = datos.ordenesCompra;
  const cuenta = useMemo(() => Object.fromEntries(ESTADOS.map((e) => [e, ordenes.filter((o) => o.estado === e).length])), [ordenes]);
  const visibles = filtro === "TODAS" ? ordenes : ordenes.filter((o) => o.estado === filtro);
  const activos = datos.proveedores.filter((p) => p.activo);

  return (
    <>
      <div className="cmp-fila">
        <div className="cmp-chips">
          {[...ESTADOS, "TODAS"].map((e) => (
            <button type="button" key={e} className={filtro === e ? "on" : ""} onClick={() => setFiltro(e)}>
              {e === "BORRADOR" ? "Pendientes de aprobación" : e[0] + e.slice(1).toLowerCase()} ({e === "TODAS" ? ordenes.length : cuenta[e]})
            </button>
          ))}
        </div>
        <button type="button" className="cmp-btn" style={{ background: "#0d47a1" }} onClick={() => setNueva((v) => !v)}>
          {nueva ? "Cancelar" : "+ Nueva orden"}
        </button>
      </div>

      {nueva && <NuevaOrden proveedores={activos} productos={datos.productos} ejecutar={ejecutar} alCrear={() => { setNueva(false); setFiltro("BORRADOR"); }} />}

      {visibles.length === 0 && <p className="cmp-sub">No hay órdenes en este estado.</p>}
      {visibles.map((o) => <TarjetaOrden key={o.id} orden={o} proveedores={activos} ejecutar={ejecutar} />)}
    </>
  );
}

function TarjetaOrden({ orden: o, proveedores, ejecutar }) {
  const [recibiendo, setRecibiendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [lineas, setLineas] = useState(() => o.detalles.map((d, i) => ({
    productoId: d.productoId, nombre: d.producto?.nombreComercial ?? d.productoId,
    numeroLote: `LT-${o.id.slice(-6).toUpperCase()}-${i + 1}`, fechaVencimiento: enUnAnio(), cantidad: d.cantidad
  })));

  const aprobar = async () => {
    setEnviando(true);
    await ejecutar(
      () => gql(`mutation($id: ID!) { aprobarOrdenCompra(id: $id) { aprobada error orden { id estado confirmacionProveedor } } }`, { id: o.id }),
      (r) => r.aprobarOrdenCompra.aprobada
        ? `Orden ${o.id} aprobada por el proveedor (confirmación ${r.aprobarOrdenCompra.orden.confirmacionProveedor}).`
        : `El proveedor no aceptó la orden: ${r.aprobarOrdenCompra.error}. Sigue en borrador; puede reintentar.`
    );
    setEnviando(false);
  };

  const cambiarProveedor = (proveedorId) => ejecutar(
    () => gql(`mutation($o: ID!, $p: ID!) { asignarProveedorOrden(ordenId: $o, proveedorId: $p) { id } }`, { o: o.id, p: proveedorId }),
    "Proveedor actualizado."
  );

  const recibir = async () => {
    setEnviando(true);
    const r = await ejecutar(
      () => gql(`mutation($id: ID!, $l: [LoteRecibidoInput!]!) { recibirOrdenCompra(id: $id, lotes: $l) { id estado } }`, {
        id: o.id,
        l: lineas.map(({ productoId, numeroLote, fechaVencimiento, cantidad }) => ({ productoId, numeroLote, fechaVencimiento, cantidad: Number(cantidad) }))
      }),
      `Mercadería de ${o.id} recibida: Inventario está registrando los lotes.`
    );
    setEnviando(false);
    if (r) setRecibiendo(false);
  };

  const editar = (i, campo, valor) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)));

  return (
    <div className="cmp-orden" style={{ borderLeftColor: COLOR[o.estado] }}>
      <div className="cmp-fila">
        <div>
          <strong>{o.id}</strong> <span className="cmp-estado" style={{ background: COLOR[o.estado] }}>{o.estado}</span>
          <div className="cmp-sub">
            {fecha(o.fechaEmision)} · {o.ventaOrigenId ? `generada por la venta ${o.ventaOrigenId.slice(0, 8)}…` : "orden manual / CU-02"}
            {o.confirmacionProveedor && ` · confirmación ${o.confirmacionProveedor}`}
            {o.fechaRecepcion && ` · recibida ${fecha(o.fechaRecepcion)}`}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{bs(o.montoTotal)}</div>
          {o.estado === "BORRADOR" ? (
            <select value={o.proveedorId} onChange={(e) => cambiarProveedor(e.target.value)} aria-label="Proveedor">
              {!proveedores.some((p) => p.id === o.proveedorId) && <option value={o.proveedorId}>{o.proveedorNombre} (inactivo)</option>}
              {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          ) : <div className="cmp-sub">{o.proveedorNombre}</div>}
        </div>
      </div>

      <table className="cmp-tabla">
        <thead><tr><th>Producto</th><th style={{ textAlign: "right" }}>Cant.</th><th style={{ textAlign: "right" }}>Costo</th><th style={{ textAlign: "right" }}>Subtotal</th></tr></thead>
        <tbody>
          {o.detalles.map((d) => (
            <tr key={d.productoId}>
              <td>{d.producto?.nombreComercial ?? d.productoId}</td>
              <td style={{ textAlign: "right" }}>{d.cantidad}</td>
              <td style={{ textAlign: "right" }}>{bs(d.costoUnitario)}</td>
              <td style={{ textAlign: "right" }}>{bs(d.subtotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {o.ultimoError && o.estado === "BORRADOR" && (
        <p className="cmp-aviso" style={{ background: "#fff3e0", color: "#e65100" }}>Último intento fallido: {o.ultimoError}</p>
      )}
      {o.motivoAnulacion && <p className="cmp-sub">Anulada: {o.motivoAnulacion}</p>}

      {o.estado === "ENTREGADA" && o.lotesRecibidos.length > 0 && (
        <table className="cmp-tabla">
          <thead><tr><th>Lote recibido</th><th>Producto</th><th>Vence</th><th style={{ textAlign: "right" }}>Unidades</th></tr></thead>
          <tbody>
            {o.lotesRecibidos.map((l) => (
              <tr key={`${l.productoId}-${l.numeroLote}`}>
                <td>{l.numeroLote}</td><td>{l.producto?.nombreComercial ?? l.productoId}</td><td>{l.fechaVencimiento}</td>
                <td style={{ textAlign: "right" }}>{l.cantidad}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 10, justifyContent: "flex-end" }}>
        {o.estado === "BORRADOR" && (
          <button type="button" className="cmp-btn" style={{ background: "#2e7d32" }} disabled={enviando} onClick={aprobar}>
            {enviando ? "Enviando al proveedor…" : "✔ Aprobar y enviar al proveedor"}
          </button>
        )}
        {o.estado === "APROBADA" && !recibiendo && (
          <button type="button" className="cmp-btn" style={{ background: "#6a1b9a" }} onClick={() => setRecibiendo(true)}>📦 Recibir mercadería</button>
        )}
      </div>

      {recibiendo && (
        <div style={{ background: "#f8fafc", borderRadius: 10, padding: 12, marginTop: 10 }}>
          <strong>Recepción de mercadería</strong>
          <div className="cmp-sub">Cada línea entra a Inventario como un lote nuevo (evento orden.recibida).</div>
          <table className="cmp-tabla">
            <thead><tr><th>Producto</th><th>N° de lote</th><th>Vencimiento</th><th>Unidades recibidas</th></tr></thead>
            <tbody>
              {lineas.map((l, i) => (
                <tr key={l.productoId}>
                  <td>{l.nombre}</td>
                  <td><input value={l.numeroLote} onChange={(e) => editar(i, "numeroLote", e.target.value)} aria-label="Número de lote" /></td>
                  <td><input type="date" value={l.fechaVencimiento} onChange={(e) => editar(i, "fechaVencimiento", e.target.value)} aria-label="Vencimiento" /></td>
                  <td><input type="number" min="1" value={l.cantidad} style={{ width: 90 }} onChange={(e) => editar(i, "cantidad", e.target.value)} aria-label="Unidades" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
            <button type="button" className="cmp-btn sec" onClick={() => setRecibiendo(false)}>Cancelar</button>
            <button type="button" className="cmp-btn" style={{ background: "#6a1b9a" }} disabled={enviando} onClick={recibir}>Confirmar recepción</button>
          </div>
        </div>
      )}
    </div>
  );
}

function NuevaOrden({ proveedores, productos, ejecutar, alCrear }) {
  const [f, setF] = useState({ proveedorId: proveedores[0]?.id ?? "", productoId: productos[0]?.id ?? "", cantidad: 20, costoUnitario: 3.5 });
  const crear = async (e) => {
    e.preventDefault();
    const proveedor = proveedores.find((p) => p.id === f.proveedorId);
    const r = await ejecutar(
      () => gql(`mutation($p: String!, $n: String!, $d: [DetalleOrdenInput!]!) {
        crearOrdenCompra(proveedorId: $p, proveedorNombre: $n, detalles: $d) { id } }`, {
        p: proveedor.id, n: proveedor.nombre,
        d: [{ productoId: f.productoId, cantidad: Number(f.cantidad), costoUnitario: Number(f.costoUnitario) }]
      }),
      (r) => `Orden ${r.crearOrdenCompra.id} creada en borrador.`
    );
    if (r) alCrear();
  };
  return (
    <form className="cmp-form" onSubmit={crear}>
      <label>Proveedor
        <select value={f.proveedorId} onChange={(e) => setF({ ...f, proveedorId: e.target.value })}>
          {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
      </label>
      <label>Producto
        <select value={f.productoId} onChange={(e) => setF({ ...f, productoId: e.target.value })}>
          {productos.map((p) => <option key={p.id} value={p.id}>{p.nombreComercial} {p.concentracion}</option>)}
        </select>
      </label>
      <label>Cantidad<input type="number" min="1" value={f.cantidad} onChange={(e) => setF({ ...f, cantidad: e.target.value })} /></label>
      <label>Costo unitario (Bs)<input type="number" min="0" step="0.1" value={f.costoUnitario} onChange={(e) => setF({ ...f, costoUnitario: e.target.value })} /></label>
      <button type="submit" className="cmp-btn" style={{ background: "#0d47a1" }} disabled={!f.proveedorId || !f.productoId}>Crear borrador</button>
    </form>
  );
}

const VACIO = { nombre: "", nit: "", contacto: "", telefono: "", email: "", diasEntrega: 3 };

function Proveedores({ proveedores, ejecutar }) {
  const [editando, setEditando] = useState(null); // null | "nuevo" | id
  const [f, setF] = useState(VACIO);

  const abrir = (p) => {
    setEditando(p ? p.id : "nuevo");
    setF(p ? { nombre: p.nombre, nit: p.nit, contacto: p.contacto ?? "", telefono: p.telefono ?? "", email: p.email ?? "", diasEntrega: p.diasEntrega } : VACIO);
  };

  const guardar = async (e) => {
    e.preventDefault();
    const input = { ...f, diasEntrega: Number(f.diasEntrega), contacto: f.contacto || null, telefono: f.telefono || null, email: f.email || null };
    const r = editando === "nuevo"
      ? await ejecutar(() => gql(`mutation($i: ProveedorInput!) { registrarProveedor(input: $i) { id } }`, { i: input }), (r) => `Proveedor ${r.registrarProveedor.id} registrado.`)
      : await ejecutar(() => gql(`mutation($id: ID!, $i: ProveedorInput!) { actualizarProveedor(id: $id, input: $i) { id } }`, { id: editando, i: input }), "Proveedor actualizado.");
    if (r) setEditando(null);
  };

  const alternar = (p) => ejecutar(
    () => gql(`mutation($id: ID!, $a: Boolean!) { cambiarEstadoProveedor(id: $id, activo: $a) { id } }`, { id: p.id, a: !p.activo }),
    `${p.nombre} ${p.activo ? "desactivado" : "activado"}.`
  );

  return (
    <>
      <div className="cmp-fila" style={{ marginBottom: 10 }}>
        <span className="cmp-sub">{proveedores.filter((p) => p.activo).length} activo(s) de {proveedores.length}</span>
        {editando === null && <button type="button" className="cmp-btn" style={{ background: "#0d47a1" }} onClick={() => abrir(null)}>+ Nuevo proveedor</button>}
      </div>

      {editando !== null && (
        <form className="cmp-form" onSubmit={guardar}>
          <label>Nombre<input required value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
          <label>NIT<input required value={f.nit} inputMode="numeric" onChange={(e) => setF({ ...f, nit: e.target.value })} /></label>
          <label>Contacto<input value={f.contacto} onChange={(e) => setF({ ...f, contacto: e.target.value })} /></label>
          <label>Teléfono<input value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} /></label>
          <label>Email<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label>Días de entrega<input type="number" min="0" max="90" value={f.diasEntrega} onChange={(e) => setF({ ...f, diasEntrega: e.target.value })} /></label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="cmp-btn sec" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" className="cmp-btn" style={{ background: "#2e7d32" }}>{editando === "nuevo" ? "Registrar" : "Guardar"}</button>
          </div>
        </form>
      )}

      <table className="cmp-tabla">
        <thead><tr><th>Proveedor</th><th>NIT</th><th>Contacto</th><th>Entrega</th><th>Estado</th><th /></tr></thead>
        <tbody>
          {proveedores.map((p) => (
            <tr key={p.id} style={{ opacity: p.activo ? 1 : 0.55 }}>
              <td><strong>{p.nombre}</strong><div className="cmp-sub">{p.id}</div></td>
              <td>{p.nit}</td>
              <td>{p.contacto ?? "—"}<div className="cmp-sub">{[p.telefono, p.email].filter(Boolean).join(" · ")}</div></td>
              <td>{p.diasEntrega} día(s)</td>
              <td><span className="cmp-estado" style={{ background: p.activo ? "#2e7d32" : "#757575" }}>{p.activo ? "ACTIVO" : "INACTIVO"}</span></td>
              <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                <button type="button" className="cmp-btn sec" onClick={() => abrir(p)}>Editar</button>{" "}
                <button type="button" className="cmp-btn sec" onClick={() => alternar(p)}>{p.activo ? "Desactivar" : "Activar"}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
