const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { definir, buscarProducto } = require("../src/herramientas");
const { crearProtocolo, VERSION_PROTOCOLO } = require("../src/protocolo");
const { crearAgente, interpretarPorReglas } = require("../src/agente");

const futuro = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const PRODUCTOS = [
  { id: "amx", codigoBarras: "7800012345678", nombreComercial: "Amoxicilina 500mg", principioActivo: "Amoxicilina", concentracion: "500 mg",
    stockTotal: 35, stockMinimo: 10, requiereReceta: true, bajoStockMinimo: false,
    lotes: [{ id: "l1", numeroLote: "LT-AMX-2026-01", fechaVencimiento: futuro(220), stockDisponible: 20 },
            { id: "l2", numeroLote: "LT-AMX-2025-09", fechaVencimiento: futuro(5), stockDisponible: 15 }] },
  { id: "ome", codigoBarras: "7800012345682", nombreComercial: "Omeprazol 20mg", principioActivo: "Omeprazol", concentracion: "20 mg",
    stockTotal: 8, stockMinimo: 12, requiereReceta: false, bajoStockMinimo: true,
    lotes: [{ id: "l3", numeroLote: "LT-OME-2026-02", fechaVencimiento: futuro(-9), stockDisponible: 8 }] }
];

/** Gateway falso: responde según la query, como el supergrafo con el seed. */
function gatewayFalso() {
  const consultas = [];
  return {
    consultas,
    async consultar(query, variables) {
      consultas.push({ query, variables });
      if (query.includes("crearOrdenCompra")) return { crearOrdenCompra: { id: "ORD-1", estado: "BORRADOR", montoTotal: 35 } };
      if (query.includes("reporteVentasSemanales")) {
        return {
          reporteVentasSemanales: { totalRecaudado: 13.3, cantidadTransacciones: 2, productosMasVendidos: [
            { productoId: "amx", descripcion: "Amoxicilina", cantidad: 1, subtotal: 4.5, producto: { nombreComercial: "Amoxicilina 500mg" } },
            { productoId: "par", descripcion: "Paracetamol", cantidad: 2, subtotal: 5, producto: { nombreComercial: "Paracetamol 500mg" } }] },
          productosBajoStockMinimo: [{ nombreComercial: "Omeprazol 20mg", stockTotal: 8, stockMinimo: 12 }]
        };
      }
      if (query.includes("productosBajoStockMinimo")) return { productosBajoStockMinimo: PRODUCTOS.filter(p => p.bajoStockMinimo) };
      if (query.includes("lotesPorVencer")) return { lotesPorVencer: [PRODUCTOS[0].lotes[1]], productos: PRODUCTOS };
      if (query.includes("ventas {")) {
        const hoy = new Date().toISOString();
        return { productos: PRODUCTOS, ventas: [{ fechaEmision: hoy, estado: "CONFIRMADA", items: [{ productoId: "amx", cantidad: 3 }] },
                                                 { fechaEmision: hoy, estado: "COMPENSADA", items: [{ productoId: "amx", cantidad: 50 }] }] };
      }
      if (query.includes("productos {")) return { productos: PRODUCTOS };
      throw new Error("query no esperada: " + query);
    }
  };
}

function montar() {
  const gateway = gatewayFalso();
  const llamadasModelos = [];
  const fetchImpl = async (url, opciones) => {
    llamadasModelos.push({ url, cuerpo: JSON.parse(opciones.body) });
    return { ok: true, json: async () => ({ modelo: "holt", punto_de_reorden_sugerido: 40, proyeccion_diaria: [3, 3] }) };
  };
  const herramientas = definir({ gateway, modelosUrl: "http://modelos", fetchImpl });
  return { gateway, herramientas, llamadasModelos, protocolo: crearProtocolo({ herramientas }) };
}

describe("Herramientas MCP sobre el gateway", () => {
  test("consultar_stock distingue stock total de stock vendible (lotes vencidos)", async () => {
    const { herramientas } = montar();
    const r = await herramientas.ejecutar("consultar_stock_medicamento", { producto: "omeprazol" });
    assert.equal(r.encontrado, true);
    const ome = r.resultados[0];
    assert.equal(ome.stockTotal, 8);
    assert.equal(ome.stockVendible, 0);
    assert.equal(ome.estado, "SIN_STOCK_VENDIBLE");
    assert.equal(ome.lotesVencidos.length, 1);
  });

  test("la búsqueda tolera acentos, mayúsculas y la concentración", () => {
    assert.equal(buscarProducto(PRODUCTOS, "AMOXICILÍNA 500mg")[0].id, "amx");
    assert.equal(buscarProducto(PRODUCTOS, "7800012345682")[0].id, "ome");
    assert.deepEqual(buscarProducto(PRODUCTOS, "aspirina"), []);
  });

  test("reporte de ventas calcula el ticket promedio y ordena el top por unidades", async () => {
    const { herramientas, gateway } = montar();
    const r = await herramientas.ejecutar("reporte_ventas_semanales", { periodo: "mes" });
    assert.equal(r.ticketPromedio, 6.65);
    assert.equal(r.productosTop[0].nombre, "Paracetamol 500mg");
    assert.equal(r.alertasStock[0].producto, "Omeprazol 20mg");
    assert.deepEqual(gateway.consultas.at(-1).variables, { d: 30 });
  });

  test("pronosticar_demanda arma la serie con ventas CONFIRMADAS y llama a models-service", async () => {
    const { herramientas, llamadasModelos } = montar();
    const r = await herramientas.ejecutar("pronosticar_demanda", { producto: "amoxicilina", dias: 7 });
    const serie = llamadasModelos[0].cuerpo.historico_ventas_dias;
    assert.equal(serie.length, 28);
    assert.equal(serie.at(-1), 3, "la venta compensada no debe contar");
    assert.match(r.recomendacion, /Reponer/);
  });

  test("valida los argumentos contra el inputSchema", async () => {
    const { herramientas } = montar();
    await assert.rejects(herramientas.ejecutar("consultar_stock_medicamento", {}), /obligatorio 'producto'/);
    await assert.rejects(herramientas.ejecutar("lotes_por_vencer", { dias: "muchos" }), /tipo integer/);
    await assert.rejects(herramientas.ejecutar("lotes_por_vencer", { otro: 1 }), /no reconocido/);
  });

  test("generar_orden_reposicion ejecuta la mutación real del subgrafo de Compras", async () => {
    const { herramientas, gateway } = montar();
    const r = await herramientas.ejecutar("generar_orden_reposicion", { productoId: "ome", cantidad: 10 });
    assert.equal(r.id, "ORD-1");
    assert.deepEqual(gateway.consultas.at(-1).variables.d, [{ productoId: "ome", cantidad: 10, costoUnitario: 3.5 }]);
  });
});

describe("Protocolo MCP (JSON-RPC)", () => {
  test("initialize anuncia versión de protocolo y capacidad de herramientas", async () => {
    const { protocolo } = montar();
    const r = await protocolo.manejar({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: VERSION_PROTOCOLO } });
    assert.equal(r.result.protocolVersion, VERSION_PROTOCOLO);
    assert.ok(r.result.capabilities.tools);
  });

  test("las notificaciones no reciben respuesta", async () => {
    const { protocolo } = montar();
    assert.equal(await protocolo.manejar({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  });

  test("tools/list expone schemas JSON válidos para cada herramienta", async () => {
    const { protocolo } = montar();
    const { result } = await protocolo.manejar({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    assert.ok(result.tools.length >= 10);
    for (const t of result.tools) {
      assert.equal(t.inputSchema.type, "object", t.name);
      assert.ok(t.description.length > 20, t.name);
    }
  });

  test("tools/call devuelve contenido de texto y estructurado", async () => {
    const { protocolo } = montar();
    const { result } = await protocolo.manejar({ jsonrpc: "2.0", id: 3, method: "tools/call",
      params: { name: "productos_bajo_stock_minimo", arguments: {} } });
    assert.equal(result.isError, false);
    assert.equal(result.structuredContent.total, 1);
    assert.match(result.content[0].text, /Omeprazol/);
  });

  test("un fallo de la herramienta es un resultado con isError, no un error de protocolo", async () => {
    const { protocolo } = montar();
    const r = await protocolo.manejar({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "consultar_stock_medicamento", arguments: {} } });
    assert.equal(r.result.isError, true);
  });

  test("herramienta o método inexistente → errores JSON-RPC", async () => {
    const { protocolo } = montar();
    assert.equal((await protocolo.manejar({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "nada" } })).error.code, -32602);
    assert.equal((await protocolo.manejar({ jsonrpc: "2.0", id: 6, method: "otro" })).error.code, -32601);
    assert.equal((await protocolo.manejar({ id: 7 })).error.code, -32600);
  });

  test("transporte stdio: un cliente MCP real puede inicializar y listar herramientas", async () => {
    const proc = spawn(process.execPath, [path.join(__dirname, "..", "index.js"), "--stdio"], {
      env: { ...process.env, GATEWAY_GRAPHQL_URL: "http://127.0.0.1:9/graphql" }
    });
    const lineas = [];
    let buffer = "";
    const listo = new Promise((resolve) => proc.stdout.on("data", (d) => {
      buffer += d;
      let i;
      while ((i = buffer.indexOf("\n")) >= 0) { lineas.push(JSON.parse(buffer.slice(0, i))); buffer = buffer.slice(i + 1); }
      if (lineas.length >= 2) resolve();
    }));
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n");
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
    await listo;
    proc.kill();
    assert.equal(lineas[0].id, 1);
    assert.equal(lineas[1].id, 2, "la notificación no debe producir una línea de respuesta");
    assert.ok(lineas[1].result.tools.some(t => t.name === "consultar_stock_medicamento"));
  });
});

describe("Agente en lenguaje natural", () => {
  test("el intérprete por reglas reconoce las intenciones habituales", () => {
    assert.deepEqual(interpretarPorReglas("Dame el reporte de ventas de la semana"), { herramienta: "reporte_ventas_semanales", argumentos: { dias: 7 } });
    assert.equal(interpretarPorReglas("¿Cuánto stock queda de amoxicilina?").argumentos.producto, "amoxicilina");
    assert.deepEqual(interpretarPorReglas("¿qué lotes vencen en los próximos 15 días?"), { herramienta: "lotes_por_vencer", argumentos: { dias: 15 } });
    assert.equal(interpretarPorReglas("productos bajo el mínimo").herramienta, "productos_bajo_stock_minimo");
    assert.equal(interpretarPorReglas("pronóstico de demanda de ibuprofeno").herramienta, "pronosticar_demanda");
    assert.equal(interpretarPorReglas("órdenes de compra del mes").herramienta, "listar_ordenes_compra_recientes");
    assert.deepEqual(interpretarPorReglas("¿cuánto se vendió hoy en efectivo y por QR?"), { herramienta: "caja_del_dia", argumentos: {} });
    assert.equal(interpretarPorReglas("cierre de caja de ayer").herramienta, "caja_del_dia");
    assert.match(interpretarPorReglas("cierre de caja de ayer").argumentos.fecha, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(interpretarPorReglas("hola"), null);
  });

  test("modo reglas responde con datos reales de la herramienta elegida", async () => {
    const { herramientas } = montar();
    const agente = crearAgente({ herramientas, entorno: {} });
    assert.equal(agente.modo, "reglas");
    const r = await agente.consultar("reporte de ventas de la semana");
    assert.equal(r.origen, "reglas");
    assert.equal(r.datos.transacciones, 2);
  });

  test("modo claude: bucle de tool use que ejecuta la herramienta y devuelve el texto final", async () => {
    const { herramientas } = montar();
    const peticiones = [];
    const respuestas = [
      { model: "claude-opus-5-5", stop_reason: "tool_use", content: [
        { type: "tool_use", id: "tu1", name: "consultar_stock_medicamento", input: { producto: "omeprazol" } }] },
      { model: "claude-opus-5-5", stop_reason: "end_turn", content: [{ type: "text", text: "Omeprazol: 8 unidades, ninguna vendible." }] }
    ];
    const clienteFalso = { beta: { messages: { create: async (p) => { peticiones.push(structuredClone(p)); return respuestas.shift(); } } } };
    const agente = crearAgente({ herramientas, anthropicFactory: () => clienteFalso, entorno: { ANTHROPIC_API_KEY: "x" } });

    const r = await agente.consultar("¿hay omeprazol?");

    assert.equal(r.origen, "claude");
    assert.equal(r.respuesta, "Omeprazol: 8 unidades, ninguna vendible.");
    assert.deepEqual(r.herramientas, [{ nombre: "consultar_stock_medicamento", argumentos: { producto: "omeprazol" } }]);
    assert.equal(peticiones[0].model, "claude-opus-5-5");
    assert.ok(peticiones[0].tools.every(t => t.input_schema && !t.inputSchema));
    // Segunda vuelta: el turno del asistente y el tool_result viajan en la conversación.
    const ultimo = peticiones[1].messages.at(-1);
    assert.equal(ultimo.role, "user");
    assert.equal(ultimo.content[0].type, "tool_result");
    assert.equal(ultimo.content[0].tool_use_id, "tu1");
    assert.match(ultimo.content[0].content, /"stockVendible":0/);
  });

  test("si la API de Claude falla, cae al intérprete por reglas y lo avisa", async () => {
    const { herramientas } = montar();
    const clienteRoto = { beta: { messages: { create: async () => { throw new Error("sin red"); } } } };
    const agente = crearAgente({ herramientas, anthropicFactory: () => clienteRoto, entorno: { ANTHROPIC_API_KEY: "x" } });
    const r = await agente.consultar("stock de amoxicilina");
    assert.equal(r.origen, "reglas");
    assert.match(r.aviso, /sin red/);
  });
});
