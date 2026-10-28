import { Cantidad } from "../../domain/value-objects/Cantidad";
import { PrecioUnitario } from "../../domain/value-objects/PrecioUnitario";
import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";

export interface ISagaPublisher {
  publish(routingKey: string, payload: Record<string, unknown>): Promise<void>;
}

export class SagaOrchestrator {
  constructor(
    private readonly ordenRepo: IOrdenCompraRepository,
    private readonly publisher: ISagaPublisher
  ) {}

  /**
   * Maneja el evento de stock bajo el mínimo disparado por Inventario
   * y genera la orden de reposición hacia el proveedor.
   */
  public async procesarStockBajoMinimo(event: {
    productoId: string;
    nombreComercial: string;
    cantidadSugeridaReposicion: number;
    forzarFallo?: boolean;
  }): Promise<string> {
    const ordenId = `ORD-${Date.now()}`;
    const orden = new OrdenDeCompra(
      ordenId,
      "PROV-DROGUERIA-CENTRAL",
      "Droguería Central Farmacéutica"
    );

    orden.agregarDetalle(
      event.productoId,
      new Cantidad(Math.max(event.cantidadSugeridaReposicion || 50, 1)),
      new PrecioUnitario(3.50)
    );

    // Paso 2: Grabar orden en DynamoDB
    await this.ordenRepo.save(orden);

    // Simulación de fallo en el segundo paso para pruebas de compensación (Spike 03 y Req 7)
    if (event.forzarFallo) {
      await this.ejecutarCompensacion(orden, event.productoId, "FALLO_FORZADO_PROVEEDOR_503");
      throw new Error(`Saga cancelada intencionalmente en Paso 2 para ${ordenId}. Compensación despachada.`);
    }

    // Si todo salió bien: aprobar orden
    orden.aprobar();
    await this.ordenRepo.save(orden);

    // Publicar evento de orden generada
    await this.publisher.publish("orden.generada", {
      ordenId: orden.getOrdenId(),
      proveedorId: orden.getProveedorId(),
      montoTotal: orden.calcularMontoTotal(),
      detalles: orden.getDetalles()
    });

    return ordenId;
  }

  /**
   * Ejecuta la compensación hacia atrás restaurando el stock en Inventario
   * y cancelando la orden en DynamoDB.
   */
  public async ejecutarCompensacion(orden: OrdenDeCompra, productoId: string, motivo: string): Promise<void> {
    orden.cancelarPorCompensacion(motivo);
    await this.ordenRepo.save(orden);

    // Publicar evento hacia RabbitMQ para que Inventario libere reservas y revierta el stock
    await this.publisher.publish("saga.compensar.inventario", {
      ordenId: orden.getOrdenId(),
      productoId,
      motivo,
      timestamp: new Date().toISOString()
    });

    // Publicar evento para que Ventas marque el estado de compensación
    await this.publisher.publish("saga.compensar.venta", {
      ordenId: orden.getOrdenId(),
      motivo,
      timestamp: new Date().toISOString()
    });
  }
}
