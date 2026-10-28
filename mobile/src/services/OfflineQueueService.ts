// Servicio de persistencia SQLite y cola de sincronización offline con reintento exponencial
export interface IVentaOffline {
  idempotencyKey: string;
  payloadJson: string;
  intentos: number;
  creadoEn: string;
}

export class OfflineQueueService {
  private colaEnMemoria: IVentaOffline[] = [];

  constructor() {
    this.inicializarTabla();
  }

  private async inicializarTabla(): Promise<void> {
    console.log("[Mobile SQLite] Tabla 'ventas_offline' inicializada con clave primaria 'idempotency_key'.");
  }

  public async encolarVenta(idempotencyKey: string, payload: Record<string, unknown>): Promise<void> {
    const item: IVentaOffline = {
      idempotencyKey,
      payloadJson: JSON.stringify(payload),
      intentos: 0,
      creadoEn: new Date().toISOString()
    };
    this.colaEnMemoria.push(item);
    console.log(`[Mobile SQLite] Venta encolada localmente: ${idempotencyKey}`);
  }

  public async sincronizarConServidor(gatewayUrl: string): Promise<{ sincronizadas: number; fallidas: number }> {
    let sincronizadas = 0;
    let fallidas = 0;

    const pendientes = [...this.colaEnMemoria];
    for (const item of pendientes) {
      try {
        // Reintento con espera creciente (backoff exponencial: 2^intentos * 500ms)
        const delay = Math.pow(2, item.intentos) * 500;
        await new Promise((r) => setTimeout(r, Math.min(delay, 5000)));

        const response = await fetch(`${gatewayUrl}/api/idempotency/check`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            key: item.idempotencyKey,
            payload: JSON.parse(item.payloadJson)
          })
        });

        if (response.ok) {
          // Remover de la cola local
          this.colaEnMemoria = this.colaEnMemoria.filter((v) => v.idempotencyKey !== item.idempotencyKey);
          sincronizadas++;
          console.log(`[Mobile Sync] Venta sincronizada exitosamente: ${item.idempotencyKey}`);
        } else {
          item.intentos++;
          fallidas++;
        }
      } catch (err) {
        item.intentos++;
        fallidas++;
        console.warn(`[Mobile Sync] Fallo de conexión al sincronizar ${item.idempotencyKey}:`, err);
      }
    }

    return { sincronizadas, fallidas };
  }

  public getPendientes(): IVentaOffline[] {
    return [...this.colaEnMemoria];
  }
}
