import * as SQLite from "expo-sqlite";
import { registrarVenta, ErrorDeRed, ItemVenta, Pago } from "./api";

/**
 * Cola offline de ventas sobre SQLite (CU-01).
 *
 * Toda venta se guarda primero en la tabla y luego se intenta enviar. La clave
 * primaria es la Idempotency-Key: aunque el teléfono reintente diez veces, el
 * servidor registra la venta una sola vez (ADR-003).
 *
 * La versión anterior guardaba la cola en un array en memoria —se perdía al
 * cerrar la app— y "sincronizaba" llamando al endpoint de idempotencia de
 * Compras, de modo que la venta nunca llegaba a Ventas.
 */
export interface VentaPendiente {
  idempotencyKey: string;
  items: ItemVenta[];
  total: number;
  medicoMatricula: string | null;
  pagos?: Pago[] | null;
  intentos: number;
  ultimoError: string | null;
  proximoIntento: number;
  creadoEn: string;
}

export interface ResultadoSync {
  sincronizadas: Array<{ idempotencyKey: string; ventaId: string; ticket: string }>;
  rechazadas: Array<{ idempotencyKey: string; motivo: string }>;
  pendientes: number;
}

const ESPERA_MAXIMA_MS = 5 * 60_000;

export class OfflineQueueService {
  private db: SQLite.SQLiteDatabase | null = null;

  private async conexion(): Promise<SQLite.SQLiteDatabase> {
    if (!this.db) {
      this.db = await SQLite.openDatabaseAsync("farma_offline.db");
      await this.db.execAsync(`
        CREATE TABLE IF NOT EXISTS ventas_offline (
          idempotency_key TEXT PRIMARY KEY NOT NULL,
          payload_json    TEXT NOT NULL,
          intentos        INTEGER NOT NULL DEFAULT 0,
          ultimo_error    TEXT,
          proximo_intento INTEGER NOT NULL DEFAULT 0,
          creado_en       TEXT NOT NULL
        );`);
    }
    return this.db;
  }

  async encolar(venta: Pick<VentaPendiente, "idempotencyKey" | "items" | "total" | "medicoMatricula" | "pagos">): Promise<void> {
    const db = await this.conexion();
    await db.runAsync(
      "INSERT OR IGNORE INTO ventas_offline (idempotency_key, payload_json, creado_en) VALUES (?, ?, ?)",
      venta.idempotencyKey,
      JSON.stringify({ items: venta.items, total: venta.total, medicoMatricula: venta.medicoMatricula, pagos: venta.pagos ?? null }),
      new Date().toISOString()
    );
  }

  async pendientes(): Promise<VentaPendiente[]> {
    const db = await this.conexion();
    const filas = await db.getAllAsync<{
      idempotency_key: string; payload_json: string; intentos: number;
      ultimo_error: string | null; proximo_intento: number; creado_en: string;
    }>("SELECT * FROM ventas_offline ORDER BY creado_en");
    return filas.map((f) => ({
      idempotencyKey: f.idempotency_key,
      ...JSON.parse(f.payload_json),
      intentos: f.intentos,
      ultimoError: f.ultimo_error,
      proximoIntento: f.proximo_intento,
      creadoEn: f.creado_en
    }));
  }

  /**
   * Envía las ventas cuyo turno de reintento llegó. Ante un fallo de red se
   * aplica backoff exponencial (1 s, 2 s, 4 s… hasta 5 min) y se detiene la
   * pasada; ante un rechazo de negocio la venta sale de la cola y se informa.
   */
  async sincronizar(): Promise<ResultadoSync> {
    const db = await this.conexion();
    const resultado: ResultadoSync = { sincronizadas: [], rechazadas: [], pendientes: 0 };
    const ahora = Date.now();

    for (const v of await this.pendientes()) {
      if (v.proximoIntento > ahora) continue;
      try {
        const r = await registrarVenta(v.idempotencyKey, v.items, v.total, v.medicoMatricula, v.pagos ?? null);
        await db.runAsync("DELETE FROM ventas_offline WHERE idempotency_key = ?", v.idempotencyKey);
        resultado.sincronizadas.push({ idempotencyKey: v.idempotencyKey, ventaId: r.id, ticket: r.numeroTicket });
      } catch (e) {
        const mensaje = e instanceof Error ? e.message : String(e);
        if (e instanceof ErrorDeRed) {
          const espera = Math.min(2 ** v.intentos * 1000, ESPERA_MAXIMA_MS);
          await db.runAsync(
            "UPDATE ventas_offline SET intentos = intentos + 1, ultimo_error = ?, proximo_intento = ? WHERE idempotency_key = ?",
            mensaje, ahora + espera, v.idempotencyKey
          );
          break;
        }
        await db.runAsync("DELETE FROM ventas_offline WHERE idempotency_key = ?", v.idempotencyKey);
        resultado.rechazadas.push({ idempotencyKey: v.idempotencyKey, motivo: mensaje });
      }
    }
    resultado.pendientes = (await this.pendientes()).length;
    return resultado;
  }
}
