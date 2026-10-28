import React, { useState, useEffect } from "react";
import { encolarVentaOffline, obtenerVentasPendientes, eliminarVentaSincronizada } from "./offlineQueue";
import { v4 as uuidv4 } from "uuid";

export default function PosApp() {
  const [carrito, setCarrito] = useState([
    { productoId: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", descripcion: "Amoxicilina 500mg", cantidad: 2, precioUnitario: 4.50 }
  ]);
  const [pendientes, setPendientes] = useState([]);
  const [mensaje, setMensaje] = useState("");

  useEffect(() => {
    cargarPendientes();
  }, []);

  const cargarPendientes = async () => {
    try {
      const list = await obtenerVentasPendientes();
      setPendientes(list || []);
    } catch (e) {
      console.warn("IndexedDB no disponible:", e);
    }
  };

  const cobrarVenta = async () => {
    const key = uuidv4();
    const venta = {
      idempotencyKey: key,
      fecha: new Date().toISOString(),
      items: carrito,
      total: carrito.reduce((acc, it) => acc + it.cantidad * it.precioUnitario, 0),
      deltaStock: -2
    };

    if (!navigator.onLine) {
      await encolarVentaOffline(venta);
      setMensaje(`⚠️ Sin conexión. Venta guardada en cola local IndexedDB (Key: ${key.substring(0, 8)}...).`);
      cargarPendientes();
    } else {
      // Enviar con idempotencia a Compras y Ventas
      try {
        const res = await fetch("http://localhost:3000/api/idempotency/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key, payload: venta })
        });
        const data = await res.json();
        setMensaje(`✅ Venta procesada online con éxito (Estado: ${data.status}).`);
      } catch (err) {
        await encolarVentaOffline(venta);
        setMensaje(`⚠️ Falló el servidor. Venta encolada localmente (Key: ${key.substring(0, 8)}...).`);
        cargarPendientes();
      }
    }
  };

  const sincronizar = async () => {
    const list = await obtenerVentasPendientes();
    for (const v of list) {
      try {
        await fetch("http://localhost:3000/api/idempotency/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: v.idempotencyKey, payload: v })
        });
        await eliminarVentaSincronizada(v.idempotencyKey);
      } catch (e) {
        console.error("Error sincronizando venta", e);
      }
    }
    setMensaje("🔄 Cola offline sincronizada con el backend.");
    cargarPendientes();
  };

  return (
    <div style={{ padding: "15px", border: "1px solid #ccc", borderRadius: "8px" }}>
      <h2>Punto de Venta (POS) - Remoto React</h2>
      <p>Terminal de facturación rápida con persistencia offline en IndexedDB.</p>

      <ul>
        {carrito.map((item, idx) => (
          <li key={idx}>
            {item.descripcion} - Cantidad: {item.cantidad} - Precio: ${item.precioUnitario} (Subtotal: ${item.cantidad * item.precioUnitario})
          </li>
        ))}
      </ul>

      <div style={{ display: "flex", gap: "10px", marginTop: "15px" }}>
        <button
          onClick={cobrarVenta}
          style={{ padding: "10px 20px", background: "#388e3c", color: "white", border: "none", borderRadius: "4px", cursor: "pointer" }}
        >
          💳 Cobrar / Emitir Ticket
        </button>
        <button
          onClick={sincronizar}
          style={{ padding: "10px 20px", background: "#1976d2", color: "white", border: "none", borderRadius: "4px", cursor: "pointer" }}
        >
          🔄 Sincronizar Pendientes ({pendientes.length})
        </button>
      </div>

      {mensaje && (
        <div style={{ marginTop: "15px", padding: "10px", background: "#f0f4c3", borderRadius: "4px" }}>
          {mensaje}
        </div>
      )}
    </div>
  );
}
