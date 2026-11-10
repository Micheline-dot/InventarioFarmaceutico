import { EstadoSaga, ESTADOS_FINALES } from "../value-objects/EstadoSaga";

export interface ItemSaga {
  productoId: string;
  cantidad: number;
}

export interface PasoSaga {
  paso: string;
  resultado: "OK" | "FALLO" | "INFO";
  detalle: string;
  fecha: string;
}

export interface ProductoBajoMinimo {
  productoId: string;
  nombreComercial?: string;
  stockActual?: number;
  stockMinimo?: number;
  cantidadSugeridaReposicion: number;
}

/**
 * Agregado que registra el estado de una saga de venta.
 *
 * Persistir el estado de cada paso es la mitigación que ADR-001 propone para el
 * riesgo de punto único de falla del orquestador: si Compras se reinicia a mitad
 * de una saga, el siguiente evento la retoma desde el estado guardado.
 *
 * Cada transición es idempotente: recibir dos veces el mismo evento (entrega
 * "al menos una vez" de RabbitMQ) no cambia el resultado. Los métodos devuelven
 * `false` cuando el evento ya había sido aplicado.
 */
export class SagaVenta {
  private constructor(
    private readonly ventaId: string,
    private estado: EstadoSaga,
    private readonly items: ItemSaga[],
    private readonly historial: PasoSaga[],
    private readonly creadaEn: Date,
    private actualizadaEn: Date,
    private productosBajoMinimo: ProductoBajoMinimo[] = [],
    private ordenReposicionId?: string,
    private motivo?: string
  ) {}

  public static iniciar(ventaId: string, items: ItemSaga[], ahora: Date = new Date()): SagaVenta {
    if (!ventaId) throw new Error("La saga necesita un ventaId");
    if (!items || items.length === 0) throw new Error(`La venta ${ventaId} no tiene items`);
    for (const it of items) {
      if (!Number.isInteger(it.cantidad) || it.cantidad <= 0) {
        throw new Error(`Cantidad inválida para el producto ${it.productoId}: ${it.cantidad}`);
      }
    }
    const saga = new SagaVenta(ventaId, EstadoSaga.INICIADA, [...items], [], ahora, ahora);
    saga.registrar("INICIO", "OK", `Venta recibida con ${items.length} item(s)`, ahora);
    return saga;
  }

  public static rehidratar(datos: {
    ventaId: string;
    estado: EstadoSaga;
    items: ItemSaga[];
    historial: PasoSaga[];
    creadaEn: Date;
    actualizadaEn: Date;
    productosBajoMinimo?: ProductoBajoMinimo[];
    ordenReposicionId?: string;
    motivo?: string;
  }): SagaVenta {
    return new SagaVenta(
      datos.ventaId, datos.estado, datos.items, datos.historial, datos.creadaEn,
      datos.actualizadaEn, datos.productosBajoMinimo ?? [], datos.ordenReposicionId, datos.motivo
    );
  }

  /** Paso 1 completado por Inventario. */
  public registrarStockReservado(productosBajoMinimo: ProductoBajoMinimo[], ahora: Date = new Date()): boolean {
    if (this.estado !== EstadoSaga.INICIADA) return false;
    this.estado = EstadoSaga.STOCK_RESERVADO;
    this.productosBajoMinimo = [...productosBajoMinimo];
    const extra = productosBajoMinimo.length > 0
      ? `; ${productosBajoMinimo.length} producto(s) quedan bajo el mínimo`
      : "";
    this.registrar("RESERVA_STOCK", "OK", `Inventario reservó el stock${extra}`, ahora);
    return true;
  }

  /** Paso 3 completado por Compras: el borrador de reposición quedó registrado. */
  public registrarBorradorReposicion(ordenId: string, ahora: Date = new Date()): boolean {
    if (this.ordenReposicionId === ordenId && this.historial.some(p => p.paso === "BORRADOR_REPOSICION")) return false;
    this.exigir(EstadoSaga.STOCK_RESERVADO, "registrar el borrador de");
    this.ordenReposicionId = ordenId;
    this.registrar("BORRADOR_REPOSICION", "OK", `Orden ${ordenId} creada en BORRADOR; la aprueba el responsable de compras`, ahora);
    return true;
  }

  /** La venta queda firme. */
  public confirmar(detalle: string, ahora: Date = new Date()): boolean {
    if (this.estado === EstadoSaga.CONFIRMADA) return false;
    this.exigir(EstadoSaga.STOCK_RESERVADO, "confirmar");
    this.estado = EstadoSaga.CONFIRMADA;
    this.registrar("CONFIRMACION", "OK", detalle, ahora);
    return true;
  }

  /**
   * El paso 3 (borrador de reposición) falló: se ordena deshacer los pasos
   * anteriores en los tres servicios.
   */
  public iniciarCompensacion(motivo: string, ordenId?: string, ahora: Date = new Date()): boolean {
    if (this.estado === EstadoSaga.COMPENSANDO || this.estado === EstadoSaga.COMPENSADA) return false;
    this.exigir(EstadoSaga.STOCK_RESERVADO, "compensar");
    this.estado = EstadoSaga.COMPENSANDO;
    this.motivo = motivo;
    if (ordenId) this.ordenReposicionId = ordenId;
    this.registrar("BORRADOR_REPOSICION", "FALLO", motivo, ahora);
    this.registrar("COMPENSACION", "INFO",
      "Se ordenó liberar el stock reservado, anular la venta y anular el borrador de reposición", ahora);
    return true;
  }

  /** Compras anuló su propio borrador como parte de la compensación. */
  public registrarBorradorAnulado(ordenId: string, ahora: Date = new Date()): boolean {
    if (this.historial.some(p => p.paso === "BORRADOR_ANULADO")) return false;
    if (this.estado !== EstadoSaga.COMPENSANDO && this.estado !== EstadoSaga.COMPENSADA) {
      throw new Error(`No se puede anular el borrador de la saga ${this.ventaId} en estado ${this.estado}`);
    }
    this.registrar("BORRADOR_ANULADO", "OK", `Orden ${ordenId} anulada`, ahora);
    return true;
  }

  /** Inventario confirmó que devolvió el stock. */
  public marcarCompensada(reservasLiberadas: number, ahora: Date = new Date()): boolean {
    if (this.estado !== EstadoSaga.COMPENSANDO) return false;
    this.estado = EstadoSaga.COMPENSADA;
    this.registrar("STOCK_LIBERADO", "OK", `Inventario liberó ${reservasLiberadas} reserva(s)`, ahora);
    return true;
  }

  /** Paso 1 falló: no hay nada que compensar, la venta se rechaza. */
  public rechazar(motivo: string, ahora: Date = new Date()): boolean {
    if (this.estado === EstadoSaga.RECHAZADA) return false;
    this.exigir(EstadoSaga.INICIADA, "rechazar");
    this.estado = EstadoSaga.RECHAZADA;
    this.motivo = motivo;
    this.registrar("RESERVA_STOCK", "FALLO", motivo, ahora);
    return true;
  }

  public estaFinalizada(): boolean {
    return ESTADOS_FINALES.has(this.estado);
  }

  private exigir(esperado: EstadoSaga, accion: string): void {
    if (this.estado !== esperado) {
      throw new Error(`No se puede ${accion} la saga ${this.ventaId} en estado ${this.estado}`);
    }
  }

  private registrar(paso: string, resultado: PasoSaga["resultado"], detalle: string, ahora: Date): void {
    this.historial.push({ paso, resultado, detalle, fecha: ahora.toISOString() });
    this.actualizadaEn = ahora;
  }

  public getVentaId(): string { return this.ventaId; }
  public getEstado(): EstadoSaga { return this.estado; }
  public getItems(): ReadonlyArray<ItemSaga> { return this.items; }
  public getHistorial(): ReadonlyArray<PasoSaga> { return this.historial; }
  public getCreadaEn(): Date { return this.creadaEn; }
  public getActualizadaEn(): Date { return this.actualizadaEn; }
  public getProductosBajoMinimo(): ReadonlyArray<ProductoBajoMinimo> { return this.productosBajoMinimo; }
  public getOrdenReposicionId(): string | undefined { return this.ordenReposicionId; }
  public getMotivo(): string | undefined { return this.motivo; }
}
