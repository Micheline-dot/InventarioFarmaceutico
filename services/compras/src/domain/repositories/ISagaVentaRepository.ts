import { SagaVenta } from "../aggregates/SagaVenta";

export interface ISagaVentaRepository {
  save(saga: SagaVenta): Promise<void>;
  findById(ventaId: string): Promise<SagaVenta | null>;
  findRecent(limite: number): Promise<SagaVenta[]>;
}
