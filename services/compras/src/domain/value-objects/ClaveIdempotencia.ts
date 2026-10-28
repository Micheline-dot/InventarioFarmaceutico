export class ClaveIdempotencia {
  private readonly valor: string;
  private readonly expiresAtTimestamp: number;

  constructor(valor: string, ttlSeconds: number = 86400) {
    if (!valor || valor.trim().length === 0) {
      throw new Error("La clave de idempotencia no puede ser vacía");
    }
    this.valor = valor.trim();
    // Expiración en segundos Unix Epoch para DynamoDB TTL
    this.expiresAtTimestamp = Math.floor(Date.now() / 1000) + ttlSeconds;
  }

  public getValor(): string {
    return this.valor;
  }

  public getExpiresAt(): number {
    return this.expiresAtTimestamp;
  }

  public estaExpirada(): boolean {
    return Math.floor(Date.now() / 1000) > this.expiresAtTimestamp;
  }
}
