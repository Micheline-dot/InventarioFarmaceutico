/**
 * Acceso al backend. En el emulador de Android, "localhost" es el propio
 * teléfono: el host del PC se alcanza en 10.0.2.2. En un dispositivo físico se
 * configura la IP de la máquina con EXPO_PUBLIC_GATEWAY_URL.
 */
export const GATEWAY_URL = process.env.EXPO_PUBLIC_GATEWAY_URL ?? "http://10.0.2.2:4000/graphql";
export const MODELOS_URL = process.env.EXPO_PUBLIC_MODELS_URL ?? "http://10.0.2.2:8085";

export class ErrorDeRed extends Error {}

export interface ItemVenta { productoId: string; descripcion: string; cantidad: number; precioUnitario: number; }
/** Cómo se cobró (sin integración bancaria): efectivo con lo recibido, o QR con su referencia. */
export interface Pago { medio: "EFECTIVO" | "QR"; monto: number; montoRecibido?: number; referencia?: string; }
export interface ProductoCatalogo {
  id: string; codigoBarras: string; nombreComercial: string; requiereReceta: boolean;
  lotes: Array<{ fechaVencimiento: string; stockDisponible: number }>;
}

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables })
    });
  } catch {
    throw new ErrorDeRed(`Sin conexión con ${GATEWAY_URL}`);
  }
  if (res.status >= 500) throw new ErrorDeRed(`Gateway HTTP ${res.status}`);
  const cuerpo = await res.json();
  if (cuerpo.errors) throw new Error(cuerpo.errors.map((e: { message: string }) => e.message).join("; "));
  return cuerpo.data as T;
}

export async function obtenerCatalogo(): Promise<ProductoCatalogo[]> {
  const data = await gql<{ productos: ProductoCatalogo[] }>(
    "{ productos { id codigoBarras nombreComercial requiereReceta lotes { fechaVencimiento stockDisponible } } }"
  );
  return data.productos;
}

export async function registrarVenta(
  idempotencyKey: string, items: ItemVenta[], total: number, medicoMatricula: string | null, pagos: Pago[] | null = null
): Promise<{ id: string; numeroTicket: string; estado: string }> {
  const data = await gql<{ registrarVentaOffline: { id: string; numeroTicket: string; estado: string } }>(
    `mutation($k: String!, $items: [ItemVentaInput!]!, $total: Float!, $m: String, $p: [PagoInput!]) {
       registrarVentaOffline(idempotencyKey: $k, items: $items, total: $total, medicoMatricula: $m, pagos: $p) { id numeroTicket estado }
     }`,
    { k: idempotencyKey, items, total, m: medicoMatricula, p: pagos }
  );
  return data.registrarVentaOffline;
}

export async function estadoVenta(ventaId: string): Promise<{ estado: string; motivo: string | null }> {
  const data = await gql<{ venta: { estado: string; motivo: string | null } }>(
    "query($id: ID!) { venta(id: $id) { estado motivo } }", { id: ventaId }
  );
  return data.venta;
}
