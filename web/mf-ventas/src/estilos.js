// Estilos del POS. Prefijo "pos-" para no chocar con el shell ni con los otros
// microfrontends que conviven en la misma página.
export const ESTILOS_POS = `
.pos { --verde:#2e7d32; --azul:#1565c0; --naranja:#ef6c00; --rojo:#c62828; --gris:#6b7280; --borde:#e5e7eb;
  display:grid; grid-template-columns:minmax(0,1fr) 360px; gap:20px; align-items:start; font-family:system-ui,-apple-system,"Segoe UI",sans-serif; color:#1f2937; }
@media (max-width: 1100px) { .pos { grid-template-columns:1fr; } }

.pos-busqueda { display:flex; gap:8px; align-items:center; margin-bottom:12px; }
.pos-busqueda input { flex:1; padding:11px 14px 11px 38px; font-size:15px; border:1px solid #cbd5e1; border-radius:10px; outline:none;
  background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' fill='none' stroke='%236b7280' stroke-width='2'%3E%3Ccircle cx='8' cy='8' r='6'/%3E%3Cpath d='m13 13 4 4'/%3E%3C/svg%3E") no-repeat 12px center; }
.pos-busqueda input:focus { border-color:var(--azul); box-shadow:0 0 0 3px #1565c022; }
.pos-resumen { font-size:13px; color:var(--gris); white-space:nowrap; }

.pos-grilla { display:grid; grid-template-columns:repeat(5, minmax(0,1fr)); gap:12px; }
@media (max-width: 900px) { .pos-grilla { grid-template-columns:repeat(3, minmax(0,1fr)); } }

.pos-tarjeta { position:relative; display:flex; flex-direction:column; background:#fff; border:1px solid var(--borde); border-radius:12px;
  overflow:hidden; cursor:pointer; text-align:left; padding:0; font:inherit; color:inherit; transition:transform .12s, box-shadow .12s, border-color .12s; }
.pos-tarjeta:hover:not(.pos-agotado) { transform:translateY(-2px); box-shadow:0 6px 16px #0000001a; border-color:#93c5fd; }
.pos-tarjeta:focus-visible { outline:3px solid #1565c055; }
.pos-tarjeta.pos-agotado { cursor:not-allowed; opacity:.6; }
.pos-tarjeta.pos-en-ticket { border-color:var(--verde); box-shadow:0 0 0 2px #2e7d3233; }
.pos-foto { position:relative; aspect-ratio:1/1; background:#f8fafc; display:flex; align-items:center; justify-content:center; border-bottom:1px solid var(--borde); }
.pos-foto img { width:100%; height:100%; object-fit:contain; }
.pos-iniciales { width:56%; aspect-ratio:1/1; border-radius:50%; display:flex; align-items:center; justify-content:center;
  font-size:22px; font-weight:700; color:#fff; }
.pos-info { padding:8px 10px 10px; display:flex; flex-direction:column; gap:3px; min-height:84px; }
.pos-nombre { font-weight:600; font-size:13.5px; line-height:1.25; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.pos-sub { font-size:12px; color:var(--gris); }
.pos-stock { margin-top:auto; font-size:12px; font-weight:600; }
.pos-lote { font-size:11px; background:#eff6ff; color:var(--azul); border-radius:6px; padding:2px 6px; align-self:flex-start; }
.pos-chip { position:absolute; top:8px; left:8px; font-size:10.5px; font-weight:700; padding:2px 7px; border-radius:999px; background:#fef3c7; color:#92400e; }
.pos-cantidad { position:absolute; top:8px; right:8px; min-width:24px; height:24px; border-radius:999px; background:var(--verde); color:#fff;
  font-size:12px; font-weight:700; display:flex; align-items:center; justify-content:center; padding:0 6px; }
.pos-acciones-foto { position:absolute; bottom:6px; right:6px; display:flex; gap:4px; opacity:0; transition:opacity .12s; }
.pos-tarjeta:hover .pos-acciones-foto, .pos-tarjeta:focus-within .pos-acciones-foto { opacity:1; }
.pos-boton-foto { border:none; border-radius:8px; background:#ffffffee; box-shadow:0 1px 4px #0003; padding:4px 7px; font-size:14px; cursor:pointer; }

.pos-paginador { display:flex; justify-content:center; align-items:center; gap:10px; margin-top:14px; font-size:13px; color:var(--gris); }
.pos-paginador button { padding:6px 12px; border:1px solid var(--borde); background:#fff; border-radius:8px; cursor:pointer; }
.pos-paginador button:disabled { opacity:.4; cursor:default; }
.pos-vacio { grid-column:1/-1; text-align:center; color:var(--gris); padding:40px 0; }

.pos-panel { background:#fff; border:1px solid var(--borde); border-radius:12px; padding:14px; position:sticky; top:12px; }
.pos-pestanas { display:flex; gap:4px; margin-bottom:12px; background:#f1f5f9; padding:4px; border-radius:10px; }
.pos-pestanas button { flex:1; border:none; background:transparent; padding:8px; border-radius:8px; cursor:pointer; font-weight:600; color:var(--gris); }
.pos-pestanas button.activa { background:#fff; color:#111827; box-shadow:0 1px 3px #0002; }
.pos-linea { display:grid; grid-template-columns:36px 1fr auto; gap:8px; align-items:center; padding:6px 0; border-bottom:1px solid #f1f5f9; }
.pos-mini { width:36px; height:36px; border-radius:8px; object-fit:contain; background:#f8fafc; border:1px solid var(--borde); }
.pos-mini-iniciales { width:36px; height:36px; border-radius:8px; color:#fff; font-size:12px; font-weight:700; display:flex; align-items:center; justify-content:center; }
.pos-contador { display:flex; align-items:center; gap:4px; }
.pos-contador button { width:24px; height:24px; border:1px solid var(--borde); background:#fff; border-radius:6px; cursor:pointer; line-height:1; }
.pos-contador input { width:52px; padding:3px; border:1px solid var(--borde); border-radius:6px; text-align:right; }
.pos-total { display:flex; justify-content:space-between; font-size:20px; font-weight:700; margin:12px 0; }
.pos-boton { padding:11px 16px; border:none; border-radius:8px; color:#fff; font-weight:600; cursor:pointer; }
.pos-boton:disabled { opacity:.5; cursor:default; }
.pos-aviso { padding:8px 10px; border-radius:8px; font-size:13px; margin:8px 0; }

.pos-venta { width:100%; text-align:left; display:block; border:none; border-left:4px solid; background:#f8fafc; padding:7px 10px; margin-bottom:6px;
  border-radius:0 8px 8px 0; cursor:pointer; font:inherit; color:inherit; }
.pos-venta:hover { background:#eef2ff; }

.pos-modal-fondo { position:fixed; inset:0; background:#0f172a99; display:flex; align-items:center; justify-content:center; z-index:1000; padding:20px; }
.pos-modal { background:#fff; border-radius:14px; width:min(720px, 100%); max-height:90vh; overflow:auto; padding:22px; box-shadow:0 20px 50px #0005; }
.pos-modal table { width:100%; border-collapse:collapse; font-size:14px; }
.pos-modal th { text-align:left; font-size:12px; color:var(--gris); font-weight:600; border-bottom:1px solid var(--borde); padding:6px 4px; }
.pos-modal td { border-bottom:1px solid #f1f5f9; padding:6px 4px; vertical-align:middle; }
.pos-pasos { list-style:none; padding:0; margin:0; border-left:2px solid var(--borde); }
.pos-pasos li { position:relative; padding:4px 0 8px 18px; font-size:13px; }
.pos-pasos li::before { content:""; position:absolute; left:-7px; top:8px; width:12px; height:12px; border-radius:50%; background:var(--color, var(--verde)); }
.pos-estado { display:inline-block; padding:3px 10px; border-radius:999px; color:#fff; font-size:12px; font-weight:700; }
`;

export const ESTILOS_COBRO = `
.pos-medios { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin:14px 0; }
.pos-medios button { display:flex; flex-direction:column; align-items:center; gap:4px; padding:12px 6px; border:2px solid #e5e7eb;
  border-radius:12px; background:#fff; cursor:pointer; font-weight:700; font-size:14px; }
.pos-medios button.activo { border-color:var(--verde); background:#f0fdf4; color:#14532d; }
.pos-campo { display:flex; flex-direction:column; gap:4px; font-size:13px; color:#4b5563; margin-top:10px; }
.pos-campo input { padding:10px 12px; font-size:18px; border:1px solid #cbd5e1; border-radius:8px; }
.pos-sugeridos { display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; }
.pos-sugeridos button { padding:6px 10px; border:1px solid #cbd5e1; background:#f8fafc; border-radius:8px; cursor:pointer; font-weight:600; }
.pos-cambio { display:flex; justify-content:space-between; align-items:baseline; margin-top:14px; padding:10px 12px; background:#f0fdf4;
  border-radius:10px; font-size:15px; }
.pos-cambio strong { font-size:24px; color:var(--verde); }
.pos-kpis { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.pos-kpis div { background:#f8fafc; border-radius:10px; padding:8px 10px; display:flex; flex-direction:column; }
.pos-kpis small { color:#6b7280; font-size:12px; } .pos-kpis strong { font-size:18px; }
.pos-caja { margin-top:10px; border:1px dashed #cbd5e1; border-radius:10px; padding:8px 10px; font-size:13.5px; }
.pos-caja div { display:flex; justify-content:space-between; padding:2px 0; }
.pos-caja .total { font-weight:800; font-size:15px; border-top:1px solid #e5e7eb; margin-top:4px; padding-top:6px; }
.pos-titulo { margin:14px 0 6px; font-size:13px; color:#374151; }
.pos-renglon { display:grid; grid-template-columns:1fr auto auto; gap:10px; font-size:13px; padding:3px 0; border-bottom:1px solid #f1f5f9; }
.pos-horas { display:flex; align-items:flex-end; gap:4px; height:90px; padding-top:6px; }
.pos-horas > div { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%; }
.pos-horas .barra { width:100%; background:var(--azul); border-radius:4px 4px 0 0; min-height:4px; }
.pos-horas small { font-size:10px; color:#6b7280; }
`;

export const COLOR_ESTADO = { SINCRONIZANDO: "#1565c0", CONFIRMADA: "#2e7d32", COMPENSADA: "#ef6c00", RECHAZADA: "#c62828" };

/** Color estable por producto para la tarjeta sin foto. */
export function colorDe(texto) {
  let h = 0;
  for (const c of String(texto)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 45%)`;
}

export const dinero = (n) => `Bs ${Number(n || 0).toFixed(2)}`;
