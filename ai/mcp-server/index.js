/**
 * Servidor MCP del inventario farmacéutico.
 *
 *   node index.js           HTTP en PORT (3333): /mcp, /mcp/tool/:name, /agente/consulta
 *   node index.js --stdio   transporte stdio, para conectar un cliente MCP real:
 *
 *     claude mcp add farmacia -- node ai/mcp-server/index.js --stdio
 *
 * Variables: GATEWAY_GRAPHQL_URL, MODELS_URL, AGENTE_MODO (reglas|claude),
 * ANTHROPIC_API_KEY (activa el agente con Claude).
 */
const readline = require("readline");
const { crearGateway } = require("./src/gateway");
const { definir } = require("./src/herramientas");
const { crearProtocolo } = require("./src/protocolo");
const { crearAgente, anthropicPorDefecto } = require("./src/agente");
const { crearApp } = require("./src/app");

const gateway = crearGateway({ url: process.env.GATEWAY_GRAPHQL_URL || "http://localhost:4000/graphql" });
const herramientas = definir({ gateway, modelosUrl: process.env.MODELS_URL || "http://localhost:8085" });
const protocolo = crearProtocolo({ herramientas });

if (process.argv.includes("--stdio")) {
  // En stdio, stdout es exclusivo del protocolo: los logs van a stderr.
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", async (linea) => {
    if (!linea.trim()) return;
    let mensaje;
    try {
      mensaje = JSON.parse(linea);
    } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }) + "\n");
      return;
    }
    const respuesta = await protocolo.manejar(mensaje);
    if (respuesta) process.stdout.write(JSON.stringify(respuesta) + "\n");
  });
  console.error(`[MCP] Transporte stdio activo · gateway ${gateway.url}`);
} else {
  const agente = crearAgente({ herramientas, anthropicFactory: anthropicPorDefecto });
  const PORT = process.env.PORT || 3333;
  crearApp({ protocolo, herramientas, agente }).listen(PORT, () => {
    console.log(`[MCP] HTTP en http://localhost:${PORT}/mcp · gateway ${gateway.url} · agente: ${agente.modo}`);
  });
}
