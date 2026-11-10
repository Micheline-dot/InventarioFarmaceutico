/**
 * Cliente del supergrafo federado (Apollo Router).
 *
 * Las herramientas MCP no tocan bases de datos: todo pasa por el gateway, igual
 * que los frontends. Así el agente ve exactamente los datos del sistema, con las
 * mismas reglas de negocio aplicadas por cada microservicio.
 */
class ErrorGateway extends Error {
  constructor(mensaje, errores) {
    super(mensaje);
    this.name = "ErrorGateway";
    this.errores = errores;
  }
}

function crearGateway({ url, fetchImpl = fetch, timeoutMs = 8000 }) {
  async function consultar(query, variables = {}) {
    let res;
    try {
      res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (e) {
      throw new ErrorGateway(`El gateway GraphQL no responde (${url}): ${e.cause?.code || e.message}`);
    }
    const cuerpo = await res.json();
    if (cuerpo.errors?.length) {
      throw new ErrorGateway(cuerpo.errors.map(e => e.message).join("; "), cuerpo.errors);
    }
    return cuerpo.data;
  }
  return { consultar, url };
}

module.exports = { crearGateway, ErrorGateway };
