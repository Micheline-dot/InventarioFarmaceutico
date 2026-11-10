// Cola offline sobre IndexedDB para el Punto de Venta (CU-01).
//
// Patrón "outbox en el cliente": TODA venta se guarda primero aquí y después se
// intenta enviar. Si el envío falla (sin red, gateway caído), la venta queda en
// la cola y se reintenta con la MISMA Idempotency-Key, así que el servidor
// nunca la registra dos veces aunque el reintento llegue duplicado.
const DB_NAME = "farma_offline_pos";
const STORE_NAME = "cola_ventas";

export const colaDisponible = () => typeof indexedDB !== "undefined" && indexedDB !== null;

export function openDB() {
  return new Promise((resolve, reject) => {
    if (!colaDisponible()) {
      reject(new Error("IndexedDB no disponible en este navegador"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "idempotencyKey" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaccion(modo, operacion) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, modo);
    const req = operacion(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const encolarVentaOffline = (venta) => transaccion("readwrite", (s) => s.put(venta)).then(() => venta);
export const obtenerVentasPendientes = () => transaccion("readonly", (s) => s.getAll());
export const eliminarVentaSincronizada = (key) => transaccion("readwrite", (s) => s.delete(key));

export async function registrarIntentoFallido(venta, error) {
  return encolarVentaOffline({ ...venta, intentos: (venta.intentos || 0) + 1, ultimoError: String(error) });
}
