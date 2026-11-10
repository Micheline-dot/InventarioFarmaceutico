import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { EstadoOrden } from "../../domain/value-objects/EstadoOrden";
import { InyectorFallos } from "./InyectorFallos";

/**
 * Inyección de fallos en el paso 3 de la saga (registrar el BORRADOR), para
 * demostrar la compensación en los tres servicios.
 *
 * Simula el fallo distribuido más traicionero: DynamoDB SÍ guardó el borrador,
 * pero la confirmación no llegó (timeout). El orquestador ve un error y
 * compensa; como el borrador quedó escrito, la compensación de Compras debe
 * anularlo. Solo afecta a escrituras de órdenes en BORRADOR.
 */
export class OrdenRepositoryConFallos implements IOrdenCompraRepository {
  constructor(
    private readonly interno: IOrdenCompraRepository,
    private readonly fallos: InyectorFallos
  ) {}

  public async save(orden: OrdenDeCompra): Promise<void> {
    await this.interno.save(orden);
    if (orden.getEstado() === EstadoOrden.BORRADOR) {
      const codigo = this.fallos.siguienteFallo();
      if (codigo) {
        throw new Error(`DynamoDB no confirmó la escritura del borrador ${orden.getOrdenId()} (${codigo}, fallo inyectado)`);
      }
    }
  }

  public findById(id: string) { return this.interno.findById(id); }
  public findRecent(dias: number) { return this.interno.findRecent(dias); }
  public findAll() { return this.interno.findAll(); }
}
