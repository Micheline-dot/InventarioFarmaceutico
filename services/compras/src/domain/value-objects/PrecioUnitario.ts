export class PrecioUnitario {
  private readonly monto: number;

  constructor(monto: number) {
    if (monto < 0) {
      throw new Error(`El precio unitario no puede ser negativo, recibido: ${monto}`);
    }
    this.monto = Math.round(monto * 100) / 100;
  }

  public getMonto(): number {
    return this.monto;
  }
}
