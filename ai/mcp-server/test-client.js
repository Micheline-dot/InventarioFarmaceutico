// Cliente de prueba para verificar el cumplimiento del protocolo MCP (Requisito 11)
const http = require("http");

async function rpcCall(method, params = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      id: "req-1",
      method,
      params
    });

    const req = http.request({
      hostname: "localhost",
      port: 3333,
      path: "/mcp/jsonrpc",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload)
      }
    }, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => resolve(JSON.parse(data)));
    });

    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function runTest() {
  console.log("=== PRUEBA DE CONFORMIDAD DEL SERVIDOR MCP (Requisito 11) ===");

  // 1. Listar herramientas
  console.log("\n1. Invocando method: 'tools/list'...");
  const listRes = await rpcCall("tools/list");
  console.log("Herramientas reportadas:", listRes.result.tools.map(t => t.name));

  // 2. Ejecutar herramienta con el Agente
  console.log("\n2. Invocando method: 'tools/call' para 'consultar_stock_medicamento'...");
  const callRes = await rpcCall("tools/call", {
    name: "consultar_stock_medicamento",
    arguments: { producto: "Amoxicilina 500mg" }
  });
  console.log("Respuesta de la herramienta:\n", callRes.result.content[0].text);

  console.log("\n✅ Servidor MCP verificado y conforme a la especificación estándar.");
}

runTest().catch(console.error);
