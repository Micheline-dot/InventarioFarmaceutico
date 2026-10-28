import { ClaveIdempotencia } from "../value-objects/ClaveIdempotencia";

export interface IIdempotenciaRepository {
  /**
   * Intenta registrar una clave de forma atómica condicional.
   * Retorna true si fue registrada con éxito (primera vez).
   * Retorna false si la clave ya existía (petición duplicada).
   */
  registrarSiNoExiste(clave: ClaveIdempotencia, responsePayloadJson: string): Promise<boolean>;
  obtenerRespuestaPrevia(claveValor: string): Promise<string | null>;
}
