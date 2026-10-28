import { OrdenDeCompra } from "../aggregates/OrdenDeCompra";

export interface IOrdenCompraRepository {
  save(orden: OrdenDeCompra): Promise<void>;
  findById(id: string): Promise<OrdenDeCompra | null>;
  findRecent(dias: number): Promise<OrdenDeCompra[]>;
  findAll(): Promise<OrdenDeCompra[]>;
}
