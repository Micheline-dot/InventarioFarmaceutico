/**
 * Núcleo JSON-RPC 2.0 del servidor MCP, independiente del transporte.
 * Lo usan tanto el endpoint HTTP como el transporte stdio, que es el que
 * emplean clientes MCP como Claude Desktop o Claude Code.
 */
const VERSION_PROTOCOLO = "2025-06-18";
const INFO_SERVIDOR = { name: "farmacia-inventario-mcp", version: "2.0.0" };

const ERR = { PARSE: -32700, SOLICITUD: -32600, METODO: -32601, PARAMS: -32602, INTERNO: -32603 };

function crearProtocolo({ herramientas }) {
  /** @returns la respuesta JSON-RPC, o null si el mensaje era una notificación. */
  async function manejar(mensaje) {
    if (!mensaje || mensaje.jsonrpc !== "2.0" || typeof mensaje.method !== "string") {
      return error(mensaje?.id ?? null, ERR.SOLICITUD, "Solicitud JSON-RPC inválida");
    }
    const { id, method, params = {} } = mensaje;
    const esNotificacion = id === undefined;

    try {
      switch (method) {
        case "initialize":
          return ok(id, {
            protocolVersion: VERSION_PROTOCOLO,
            capabilities: { tools: { listChanged: false } },
            serverInfo: INFO_SERVIDOR,
            instructions: "Herramientas de consulta del inventario farmacéutico: stock, lotes, ventas, órdenes de compra, sagas y pronóstico de demanda."
          });
        case "notifications/initialized":
        case "notifications/cancelled":
          return null;
        case "ping":
          return ok(id, {});
        case "tools/list":
          return ok(id, { tools: herramientas.listar() });
        case "tools/call": {
          if (!params.name || !herramientas.existe(params.name)) {
            return error(id, ERR.PARAMS, `Herramienta desconocida: ${params.name}`);
          }
          try {
            const datos = await herramientas.ejecutar(params.name, params.arguments ?? {});
            return ok(id, { content: [{ type: "text", text: JSON.stringify(datos, null, 2) }], structuredContent: datos, isError: false });
          } catch (e) {
            // Según MCP, un fallo de la herramienta es un resultado con
            // isError (el modelo puede leerlo y corregirse), no un error de protocolo.
            return ok(id, { content: [{ type: "text", text: e.message }], isError: true });
          }
        }
        default:
          return esNotificacion ? null : error(id, ERR.METODO, `Método no encontrado: ${method}`);
      }
    } catch (e) {
      return esNotificacion ? null : error(id, ERR.INTERNO, e.message);
    }
  }

  return { manejar };
}

const ok = (id, result) => (id === undefined ? null : { jsonrpc: "2.0", id, result });
const error = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

module.exports = { crearProtocolo, VERSION_PROTOCOLO, ERR };
