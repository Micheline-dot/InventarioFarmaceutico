import React, { useRef } from "react";
import { iniciales, stockVendible } from "../catalogo.mjs";
import { colorDe } from "../estilos";

/** Foto del producto o, si no tiene, sus iniciales sobre un color estable. */
export function FotoProducto({ producto, imagen, mini = false }) {
  if (imagen) return <img className={mini ? "pos-mini" : undefined} src={imagen} alt={producto.nombreComercial} />;
  const estilo = { background: colorDe(producto.id || producto.nombreComercial) };
  return mini
    ? <div className="pos-mini-iniciales" style={estilo}>{iniciales(producto.nombreComercial)}</div>
    : <div className="pos-iniciales" style={estilo} aria-hidden="true">{iniciales(producto.nombreComercial)}</div>;
}

/**
 * Tarjeta de la cuadrícula 5 × 5. Clic (o Enter) agrega al ticket; los botones
 * 📷 / ✕ cargan o quitan la foto sin agregar el producto.
 */
export default function TarjetaProducto({ producto, loteCoincidente, imagen, enTicket, onAgregar, onCargarImagen, onQuitarImagen }) {
  const archivo = useRef(null);
  const vendibles = stockVendible(producto);
  const agotado = vendibles === 0;
  const bajoMinimo = !agotado && vendibles <= (producto.stockMinimo ?? 0);
  const colorStock = agotado ? "var(--rojo)" : bajoMinimo ? "var(--naranja)" : "var(--verde)";

  const agregar = () => { if (!agotado) onAgregar(producto); };
  const detener = (e) => e.stopPropagation();

  return (
    <div role="button" tabIndex={0} aria-disabled={agotado}
      className={`pos-tarjeta${agotado ? " pos-agotado" : ""}${enTicket ? " pos-en-ticket" : ""}`}
      title={agotado ? "Sin stock vigente" : `Agregar ${producto.nombreComercial} al ticket`}
      onClick={agregar}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); agregar(); } }}>
      <div className="pos-foto">
        <FotoProducto producto={producto} imagen={imagen} />
        <div className="pos-acciones-foto" onClick={detener} onKeyDown={detener}>
          <button type="button" className="pos-boton-foto" title={imagen ? "Cambiar foto" : "Cargar foto"}
            onClick={() => archivo.current?.click()}>📷</button>
          {imagen && (
            <button type="button" className="pos-boton-foto" title="Quitar foto" onClick={() => onQuitarImagen(producto)}>✕</button>
          )}
        </div>
        <input ref={archivo} type="file" accept="image/*" hidden
          onClick={detener}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onCargarImagen(producto, f); }} />
      </div>

      {producto.requiereReceta && <span className="pos-chip">Receta</span>}
      {enTicket > 0 && <span className="pos-cantidad" aria-label={`${enTicket} en el ticket`}>{enTicket}</span>}

      <div className="pos-info">
        <span className="pos-nombre">{producto.nombreComercial}</span>
        <span className="pos-sub">{[producto.principioActivo, producto.concentracion].filter(Boolean).join(" · ")}</span>
        {loteCoincidente && (
          <span className="pos-lote">Lote {loteCoincidente.numeroLote} · vence {loteCoincidente.fechaVencimiento}</span>
        )}
        <span className="pos-stock" style={{ color: colorStock }}>
          {agotado ? "Sin stock vigente" : `${vendibles} vendibles${bajoMinimo ? " · bajo mínimo" : ""}`}
        </span>
      </div>
    </div>
  );
}
