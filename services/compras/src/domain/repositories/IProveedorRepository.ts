import { Proveedor } from "../aggregates/Proveedor";

export interface IProveedorRepository {
  save(proveedor: Proveedor): Promise<void>;
  findById(id: string): Promise<Proveedor | null>;
  findAll(): Promise<Proveedor[]>;
}
