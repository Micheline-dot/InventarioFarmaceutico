const express = require("express");
const cors = require("cors");

/**
 * Transporte HTTP:
 *   POST /mcp              JSON-RPC MCP (también /mcp/jsonrpc, ruta histórica)
 *   POST /mcp/tool/:name   invocación REST directa de una herramienta
 *   POST /agente/consulta  consulta en lenguaje natural (Voice Reporter)
 */
function crearApp({ protocolo, herramientas, agente }) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => res.json({ status: "ok", service: "mcp-server", agente: agente.modo }));

  const rpc = async (req, res) => {
    const lote = Array.isArray(req.body) ? req.body : [req.body];
    const respuestas = (await Promise.all(lote.map(m => protocolo.manejar(m)))).filter(Boolean);
    if (respuestas.length === 0) return res.status(202).end();
    res.json(Array.isArray(req.body) ? respuestas : respuestas[0]);
  };
  app.post("/mcp", rpc);
  app.post("/mcp/jsonrpc", rpc);

  app.post("/mcp/tool/:name", async (req, res) => {
    if (!herramientas.existe(req.params.name)) return res.status(404).json({ error: `Herramienta desconocida: ${req.params.name}` });
    try {
      res.json(await herramientas.ejecutar(req.params.name, req.body ?? {}));
    } catch (e) {
      res.status(e.name === "ErrorGateway" ? 502 : 400).json({ error: e.message });
    }
  });

  app.post("/agente/consulta", async (req, res) => {
    try {
      res.json(await agente.consultar(req.body?.texto));
    } catch (e) {
      res.status(e.name === "ErrorGateway" ? 502 : 400).json({ error: e.message });
    }
  });

  return app;
}

module.exports = { crearApp };
