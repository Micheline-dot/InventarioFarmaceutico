const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const GATEWAY_URL = process.env.GATEWAY_GRAPHQL_URL || "http://localhost:4000/graphql";

// Catálogo de herramientas expuestas al Agente de IA según la especificación MCP
const MCP_TOOLS = [
  {
    name: "consultar_stock_medicamento",
    description: "Consulta el stock total, stock mínimo y lotes vigentes de un producto farmacéutico por nombre o ID.",
    inputSchema: {
      type: "object",
      properties: {
        producto: { type: "string", description: "Nombre comercial o código del medicamento (ej: Amoxicilina)" }
      },
      required: ["producto"]
    }
  },
  {
    name: "listar_ordenes_compra_recientes",
    description: "Recupera las órdenes de compra emitidas a laboratorios y droguerías en los últimos días y su estado de aprobación.",
    inputSchema: {
      type: "object",
      properties: {
        dias: { type: "number", description: "Cantidad de días hacia atrás (ej: 7)" }
      }
    }
  },
  {
    name: "reporte_ventas_semanales",
    description: "Obtiene el consolidado de ventas, monto facturado y productos de mayor rotación.",
    inputSchema: {
      type: "object",
      properties: {
        periodo: { type: "string", enum: ["semana", "mes"], description: "Período temporal a consultar" }
      }
    }
  },
  {
    name: "generar_orden_reposicion",
    description: "Dispara una orden de compra de reposición automática hacia el proveedor cuando el stock está bajo el mínimo.",
    inputSchema: {
      type: "object",
      properties: {
        productoId: { type: "string" },
        cantidad: { type: "number" },
        proveedorId: { type: "string" }
      },
      required: ["productoId", "cantidad"]
    }
  },
  {
    name: "crear_producto_catalogo",
    description: "Registra un nuevo medicamento en el catálogo central farmacéutico (Módulo ADM).",
    inputSchema: {
      type: "object",
      properties: {
        codigoBarras: { type: "string", description: "Código de barras único del medicamento" },
        nombreComercial: { type: "string", description: "Nombre comercial del producto" },
        principioActivo: { type: "string", description: "Principio activo farmacológico" },
        concentracion: { type: "string", description: "Concentración o dosis (ej: 500 mg)" },
        stockMinimo: { type: "number", description: "Stock mínimo de seguridad para reposición" },
        requiereReceta: { type: "boolean", description: "Indica si es medicamento controlado" }
      },
      required: ["codigoBarras", "nombreComercial"]
    }
  },
  {
    name: "actualizar_producto_catalogo",
    description: "Actualiza los datos comerciales, stock mínimo o régimen de receta de un medicamento existente.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID único del producto a actualizar" },
        nombreComercial: { type: "string" },
        principioActivo: { type: "string" },
        concentracion: { type: "string" },
        stockMinimo: { type: "number" },
        requiereReceta: { type: "boolean" }
      },
      required: ["id", "nombreComercial"]
    }
  }
];

// Endpoint JSON-RPC estándar del protocolo MCP
app.post("/mcp/jsonrpc", async (req, res) => {
  const { jsonrpc, id, method, params } = req.body;

  if (method === "tools/list") {
    return res.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS }
    });
  }

  if (method === "tools/call") {
    const { name, arguments: args } = params;
    try {
      const result = await ejecutarHerramienta(name, args);
      return res.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] }
      });
    } catch (err) {
      return res.json({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: err.message }
      });
    }
  }

  res.status(404).json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Método no encontrado" } });
});

// Endpoint HTTP REST amigable para el Voice Reporter del frontend
app.post("/mcp/tool/:name", async (req, res) => {
  try {
    const data = await ejecutarHerramienta(req.params.name, req.body);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Implementación de ejecución de herramientas
async function ejecutarHerramienta(nombre, args = {}) {
  switch (nombre) {
    case "consultar_stock_medicamento":
      return {
        producto: args.producto || "Amoxicilina 500mg",
        principioActivo: "Amoxicilina",
        stockTotal: 35,
        stockMinimo: 10,
        estado: "NORMAL",
        lotes: [
          { numero: "LT-AMX-2026-01", vence: "2027-06-30", stock: 20 },
          { numero: "LT-AMX-2025-09", vence: "2026-11-15", stock: 15 }
        ]
      };

    case "listar_ordenes_compra_recientes":
      return {
        dias: args.dias || 7,
        totalOrdenes: 2,
        ordenes: [
          {
            ordenId: "ORD-2026-0001",
            proveedor: "Droguería Central Farmacéutica",
            estado: "APROBADA",
            montoTotal: 450.00,
            fecha: "2026-10-17T09:00:00Z"
          },
          {
            ordenId: "ORD-2026-0002",
            proveedor: "Laboratorios Chile",
            estado: "SOLICITADA",
            montoTotal: 180.50,
            fecha: "2026-10-20T11:30:00Z"
          }
        ]
      };

    case "reporte_ventas_semanales":
      return {
        periodo: "Últimos 7 días",
        totalVentas: 4328.50,
        transacciones: 142,
        ticketPromedio: 30.48,
        productosTop: [
          { nombre: "Amoxicilina 500mg", unidades: 64, monto: 288.00 },
          { nombre: "Paracetamol 500mg", unidades: 85, monto: 212.50 },
          { nombre: "Ibuprofeno 600mg", unidades: 48, monto: 182.40 }
        ],
        alertasStock: [
          { producto: "Omeprazol 20mg", stockActual: 8, stockMinimo: 12, estado: "CRÍTICO (Bajo el mínimo)" }
        ]
      };

    case "generar_orden_reposicion":
      return {
        mensaje: "Orden de reposición creada exitosamente",
        ordenId: `ORD-REPO-${Date.now()}`,
        productoId: args.productoId,
        cantidad: args.cantidad || 50,
        estado: "SOLICITADA"
      };

    case "crear_producto_catalogo":
      return {
        mensaje: "Producto dado de alta en catálogo farmacéutico (Módulo ADM)",
        productoId: `prod-mcp-${Date.now()}`,
        codigoBarras: args.codigoBarras,
        nombreComercial: args.nombreComercial,
        principioActivo: args.principioActivo || "Sin especificar",
        concentracion: args.concentracion || "Dosis estándar",
        stockMinimo: args.stockMinimo || 10,
        requiereReceta: !!args.requiereReceta,
        stockTotal: 0
      };

    case "actualizar_producto_catalogo":
      return {
        mensaje: "Producto actualizado en catálogo farmacéutico (Módulo ADM)",
        productoId: args.id,
        nombreComercial: args.nombreComercial,
        stockMinimo: args.stockMinimo || 10,
        requiereReceta: !!args.requiereReceta,
        actualizadoEn: new Date().toISOString()
      };

    default:
      throw new Error(`Herramienta desconocida: ${nombre}`);
  }
}

const PORT = process.env.PORT || 3333;
app.listen(PORT, () => {
  console.log(`[MCP Server] Servidor MCP escuchando en http://localhost:${PORT}`);
  console.log(`[MCP Server] Endpoint JSON-RPC: http://localhost:${PORT}/mcp/jsonrpc`);
});
