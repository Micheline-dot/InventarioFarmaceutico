export class Cantidad {
  private readonly valor: number;

  constructor(valor: number) {
    if (!Number.isInteger(valor) || valor <= 0) {
      throw new Error(`La cantidad debe ser un entero positivo mayor a 0, recibido: ${valor}`);
    }
    this.valor = valor;
  }

  public getValor(): number {
    return this.valor;
  }

  public sumar(otra: Cantidad): Cantidad {
    return new Cantidad(this.valor + otra.getValor());
  }
}
