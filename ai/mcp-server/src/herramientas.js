/**
 * Herramientas MCP del agente de farmacia.
 *
 * Cada herramienta consulta el supergrafo real (o models-service para el
 * pronóstico). La versión anterior devolvía JSON escrito a mano: la variable
 * GATEWAY_URL se definía y nunca se usaba.
 */

const normalizar = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const hoyISO = () => new Date().toISOString().slice(0, 10);

const CAMPOS_PRODUCTO = `id codigoBarras nombreComercial principioActivo concentracion
  stockTotal stockMinimo requiereReceta bajoStockMinimo
  lotes { id numeroLote fechaVencimiento stockDisponible }`;

/** Busca el producto que mejor coincide con un texto libre (nombre, principio activo, código o id). */
function buscarProducto(productos, texto) {
  const q = normalizar(texto);
  if (!q) return [];
  const exactos = productos.filter(p => p.id === texto || p.codigoBarras === texto);
  if (exactos.length) return exactos;
  const palabras = q.split(/\s+/).filter(w => w.length > 2 && !/^\d+(mg|ml|g)?$/.test(w));
  const puntaje = (p) => {
    const campo = normalizar(`${p.nombreComercial} ${p.principioActivo}`);
    return palabras.filter(w => campo.includes(w)).length;
  };
  const conPuntaje = productos.map(p => [p, puntaje(p)]).filter(([, s]) => s > 0);
  const maximo = Math.max(0, ...conPuntaje.map(([, s]) => s));
  return conPuntaje.filter(([, s]) => s === maximo).map(([p]) => p);
}

function resumenProducto(p) {
  const hoy = hoyISO();
  const vigentes = p.lotes.filter(l => l.fechaVencimiento >= hoy);
  const vencidos = p.lotes.filter(l => l.fechaVencimiento < hoy && l.stockDisponible > 0);
  const vendible = vigentes.reduce((s, l) => s + l.stockDisponible, 0);
  return {
    productoId: p.id,
    producto: p.nombreComercial,
    codigoBarras: p.codigoBarras,
    principioActivo: p.principioActivo,
    requiereReceta: p.requiereReceta,
    stockTotal: p.stockTotal,
    stockVendible: vendible,
    stockMinimo: p.stockMinimo,
    estado: vendible === 0 ? "SIN_STOCK_VENDIBLE" : p.bajoStockMinimo ? "BAJO_MINIMO" : "NORMAL",
    lotesVigentes: vigentes.map(l => ({ numero: l.numeroLote, vence: l.fechaVencimiento, stock: l.stockDisponible })),
    lotesVencidos: vencidos.map(l => ({ numero: l.numeroLote, vencio: l.fechaVencimiento, stock: l.stockDisponible }))
  };
}

function definir({ gateway, modelosUrl, fetchImpl = fetch }) {
  const herramientas = [
    {
      name: "consultar_stock_medicamento",
      description: "Consulta stock total, stock vendible (lotes no vencidos), stock mínimo y lotes de un medicamento. Acepta nombre comercial, principio activo, código de barras o id.",
      inputSchema: {
        type: "object",
        properties: { producto: { type: "string", description: "Ej.: 'amoxicilina', '7800012345678'" } },
        required: ["producto"],
        additionalProperties: false
      },
      async ejecutar({ producto }) {
        const { productos } = await gateway.consultar(`{ productos { ${CAMPOS_PRODUCTO} } }`);
        const coincidencias = buscarProducto(productos, producto);
        if (coincidencias.length === 0) {
          return { encontrado: false, consulta: producto, sugerencias: productos.slice(0, 8).map(p => p.nombreComercial) };
        }
        return { encontrado: true, resultados: coincidencias.map(resumenProducto) };
      }
    },
    {
      name: "productos_bajo_stock_minimo",
      description: "Lista los medicamentos cuyo stock está en o bajo el mínimo de seguridad.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async ejecutar() {
        const { productosBajoStockMinimo } = await gateway.consultar(`{ productosBajoStockMinimo { ${CAMPOS_PRODUCTO} } }`);
        return { total: productosBajoStockMinimo.length, productos: productosBajoStockMinimo.map(resumenProducto) };
      }
    },
    {
      name: "lotes_por_vencer",
      description: "Lotes vigentes que vencen dentro de los próximos N días (alerta de caducidad).",
      inputSchema: {
        type: "object",
        properties: { dias: { type: "integer", minimum: 1, maximum: 365, description: "Por defecto 30" } },
        additionalProperties: false
      },
      async ejecutar({ dias = 30 } = {}) {
        const { lotesPorVencer, productos } = await gateway.consultar(
          `query($d: Int!) { lotesPorVencer(dias: $d) { id numeroLote fechaVencimiento stockDisponible }
                             productos { nombreComercial lotes { id } } }`, { d: dias });
        const nombrePorLote = new Map(productos.flatMap(p => p.lotes.map(l => [l.id, p.nombreComercial])));
        return {
          dias,
          total: lotesPorVencer.length,
          lotes: lotesPorVencer.map(l => ({
            producto: nombrePorLote.get(l.id) ?? "?", lote: l.numeroLote, vence: l.fechaVencimiento, stock: l.stockDisponible
          }))
        };
      }
    },
    {
      name: "caja_del_dia",
      description: "Cierre de caja de un día calendario (hora de Bolivia): cuántas ventas hubo, total cobrado en efectivo y por QR, ventas mixtas, efectivo que debe haber en caja, cambio entregado, ventas rechazadas y productos más vendidos.",
      inputSchema: {
        type: "object",
        properties: {
          fecha: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "AAAA-MM-DD; por defecto hoy" }
        },
        additionalProperties: false
      },
      async ejecutar({ fecha } = {}) {
        const { resumenDelDia: r } = await gateway.consultar(`query($f: String) {
          resumenDelDia(fecha: $f) {
            fecha ventasConfirmadas totalRecaudado ticketPromedio totalEfectivo totalQr efectivoRecibido cambioEntregado efectivoEnCaja
            porFormaPago { forma cantidad total }
            rechazadas { cantidad total } compensadas { cantidad total } enProceso { cantidad total }
            productosMasVendidos { descripcion cantidad total producto { nombreComercial } }
          }
        }`, { f: fecha ?? null });
        return {
          fecha: r.fecha,
          ventas: r.ventasConfirmadas,
          totalCobrado: r.totalRecaudado,
          ticketPromedio: r.ticketPromedio,
          efectivo: r.totalEfectivo,
          qr: r.totalQr,
          efectivoEnCaja: r.efectivoEnCaja,
          cambioEntregado: r.cambioEntregado,
          porFormaPago: r.porFormaPago.filter(f => f.cantidad > 0),
          noCobradas: { rechazadas: r.rechazadas, compensadas: r.compensadas, enProceso: r.enProceso },
          productosTop: r.productosMasVendidos.slice(0, 5).map(p => ({ nombre: p.producto?.nombreComercial ?? p.descripcion, unidades: p.cantidad, monto: p.total }))
        };
      }
    },
    {
      name: "reporte_ventas_semanales",
      description: "Consolidado de ventas confirmadas: total facturado, transacciones, ticket promedio, productos más vendidos y alertas de stock.",
      inputSchema: {
        type: "object",
        properties: {
          dias: { type: "integer", minimum: 1, maximum: 365, description: "Ventana en días (por defecto 7)" },
          periodo: { type: "string", enum: ["semana", "mes"], description: "Alternativa a 'dias'" }
        },
        additionalProperties: false
      },
      async ejecutar({ dias, periodo } = {}) {
        const ventana = dias ?? (periodo === "mes" ? 30 : 7);
        const data = await gateway.consultar(`query($d: Int) {
          reporteVentasSemanales(dias: $d) {
            totalRecaudado cantidadTransacciones
            productosMasVendidos { productoId descripcion cantidad subtotal producto { nombreComercial } }
          }
          productosBajoStockMinimo { nombreComercial stockTotal stockMinimo }
        }`, { d: ventana });
        const r = data.reporteVentasSemanales;
        return {
          periodo: `Últimos ${ventana} días`,
          totalVentas: r.totalRecaudado,
          transacciones: r.cantidadTransacciones,
          ticketPromedio: r.cantidadTransacciones ? Math.round((r.totalRecaudado / r.cantidadTransacciones) * 100) / 100 : 0,
          productosTop: [...r.productosMasVendidos]
            .sort((a, b) => b.cantidad - a.cantidad)
            .slice(0, 5)
            .map(p => ({ nombre: p.producto?.nombreComercial ?? p.descripcion, unidades: p.cantidad, monto: Math.round(p.subtotal * 100) / 100 })),
          alertasStock: data.productosBajoStockMinimo.map(p => ({
            producto: p.nombreComercial, stockActual: p.stockTotal, stockMinimo: p.stockMinimo, estado: "BAJO EL MÍNIMO"
          }))
        };
      }
    },
    {
      name: "listar_ordenes_compra_recientes",
      description: "Órdenes de compra a proveedores de los últimos N días: BORRADOR (pendiente de aprobación), APROBADA, ANULADA o ENTREGADA, con su último error si el proveedor falló.",
      inputSchema: {
        type: "object",
        properties: { dias: { type: "integer", minimum: 1, maximum: 365 } },
        additionalProperties: false
      },
      async ejecutar({ dias = 7 } = {}) {
        const { ordenesRecientes } = await gateway.consultar(`query($d: Int) {
          ordenesRecientes(dias: $d) {
            id proveedorNombre estado fechaEmision montoTotal motivoAnulacion ultimoError ventaOrigenId
            detalles { cantidad producto { nombreComercial } }
          }
        }`, { d: dias });
        return {
          dias,
          totalOrdenes: ordenesRecientes.length,
          ordenes: ordenesRecientes.map(o => ({
            ordenId: o.id, proveedor: o.proveedorNombre, estado: o.estado, montoTotal: o.montoTotal,
            fecha: o.fechaEmision, motivoAnulacion: o.motivoAnulacion ?? undefined, ultimoError: o.ultimoError ?? undefined, ventaOrigen: o.ventaOrigenId ?? undefined,
            productos: o.detalles.map(d => `${d.producto?.nombreComercial ?? "?"} × ${d.cantidad}`)
          }))
        };
      }
    },
    {
      name: "estado_saga_venta",
      description: "Estado y pasos de la saga distribuida de una venta (reserva, reposición, confirmación o compensación).",
      inputSchema: {
        type: "object",
        properties: { ventaId: { type: "string" } },
        required: ["ventaId"],
        additionalProperties: false
      },
      async ejecutar({ ventaId }) {
        const { sagaVenta, venta } = await gateway.consultar(`query($id: ID!) {
          sagaVenta(ventaId: $id) { estado motivo historial { paso resultado detalle fecha } }
          venta(id: $id) { numeroTicket estado total }
        }`, { id: ventaId });
        if (!sagaVenta) return { encontrada: false, ventaId };
        return { encontrada: true, ventaId, ticket: venta?.numeroTicket, estadoVenta: venta?.estado, ...sagaVenta };
      }
    },
    {
      name: "pronosticar_demanda",
      description: "Pronostica la demanda diaria de un medicamento a partir de sus ventas confirmadas y calcula stock de seguridad y punto de reorden.",
      inputSchema: {
        type: "object",
        properties: {
          producto: { type: "string", description: "Nombre, código de barras o id" },
          dias: { type: "integer", minimum: 1, maximum: 60, description: "Días a proyectar (por defecto 14)" }
        },
        required: ["producto"],
        additionalProperties: false
      },
      async ejecutar({ producto, dias = 14 }) {
        const { productos, ventas } = await gateway.consultar(`{
          productos { id nombreComercial codigoBarras principioActivo stockTotal stockMinimo lotes { fechaVencimiento stockDisponible numeroLote id } }
          ventas { fechaEmision estado items { productoId cantidad } }
        }`);
        const [p] = buscarProducto(productos, producto);
        if (!p) return { encontrado: false, consulta: producto };

        const historiaDias = 28;
        const porDia = new Map();
        for (const v of ventas) {
          if (v.estado !== "CONFIRMADA") continue;
          const dia = v.fechaEmision.slice(0, 10);
          const unidades = v.items.filter(i => i.productoId === p.id).reduce((s, i) => s + i.cantidad, 0);
          porDia.set(dia, (porDia.get(dia) ?? 0) + unidades);
        }
        const serie = [];
        for (let d = historiaDias - 1; d >= 0; d--) {
          serie.push(porDia.get(new Date(Date.now() - d * 86400000).toISOString().slice(0, 10)) ?? 0);
        }

        const res = await fetchImpl(`${modelosUrl}/demanda/predict`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ producto_id: p.id, historico_ventas_dias: serie, dias_proyeccion: dias }),
          signal: AbortSignal.timeout(8000)
        }).catch(e => { throw new Error(`models-service no responde (${modelosUrl}): ${e.cause?.code || e.message}`); });
        if (!res.ok) throw new Error(`models-service respondió HTTP ${res.status}`);
        const pronostico = await res.json();

        return {
          producto: p.nombreComercial,
          stockActual: p.stockTotal,
          historiaAnalizadaDias: historiaDias,
          ventasUltimos7Dias: serie.slice(-7).reduce((a, b) => a + b, 0),
          ...pronostico,
          recomendacion: p.stockTotal <= pronostico.punto_de_reorden_sugerido
            ? `Reponer: el stock (${p.stockTotal}) está en o bajo el punto de reorden (${pronostico.punto_de_reorden_sugerido}).`
            : `Sin urgencia: el stock (${p.stockTotal}) supera el punto de reorden (${pronostico.punto_de_reorden_sugerido}).`
        };
      }
    },
    {
      name: "generar_orden_reposicion",
      description: "Crea una orden de compra de reposición en BORRADOR (el responsable la aprueba después; no contacta al proveedor). Acción con efectos: úsese solo si el usuario lo pide explícitamente.",
      inputSchema: {
        type: "object",
        properties: {
          productoId: { type: "string" },
          cantidad: { type: "integer", minimum: 1 },
          costoUnitario: { type: "number", minimum: 0, description: "Por defecto 3.50" },
          proveedorId: { type: "string" },
          proveedorNombre: { type: "string" }
        },
        required: ["productoId", "cantidad"],
        additionalProperties: false
      },
      async ejecutar({ productoId, cantidad, costoUnitario = 3.5, proveedorId = "PROV-DROGUERIA-CENTRAL", proveedorNombre = "Droguería Central Farmacéutica" }) {
        const { crearOrdenCompra } = await gateway.consultar(`mutation($p: String!, $n: String!, $d: [DetalleOrdenInput!]!) {
          crearOrdenCompra(proveedorId: $p, proveedorNombre: $n, detalles: $d) { id estado montoTotal }
        }`, { p: proveedorId, n: proveedorNombre, d: [{ productoId, cantidad, costoUnitario }] });
        return { mensaje: "Orden de reposición creada en BORRADOR: queda pendiente de aprobación del responsable de compras", ...crearOrdenCompra };
      }
    },
    {
      name: "crear_producto_catalogo",
      description: "Registra un medicamento nuevo en el catálogo (Módulo ADM). Acción con efectos.",
      inputSchema: {
        type: "object",
        properties: {
          codigoBarras: { type: "string" },
          nombreComercial: { type: "string" },
          principioActivo: { type: "string" },
          concentracion: { type: "string" },
          stockMinimo: { type: "integer", minimum: 0 },
          requiereReceta: { type: "boolean" }
        },
        required: ["codigoBarras", "nombreComercial", "principioActivo", "concentracion"],
        additionalProperties: false
      },
      async ejecutar(input) {
        const { crearProducto } = await gateway.consultar(`mutation($i: CrearProductoInput!) {
          crearProducto(input: $i) { id codigoBarras nombreComercial stockTotal stockMinimo requiereReceta }
        }`, { i: input });
        return { mensaje: "Producto dado de alta en el catálogo", ...crearProducto };
      }
    },
    {
      name: "actualizar_producto_catalogo",
      description: "Actualiza datos comerciales, stock mínimo o régimen de receta de un medicamento. Acción con efectos.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string" },
          nombreComercial: { type: "string" },
          principioActivo: { type: "string" },
          concentracion: { type: "string" },
          stockMinimo: { type: "integer", minimum: 0 },
          requiereReceta: { type: "boolean" }
        },
        required: ["id", "nombreComercial", "principioActivo", "concentracion"],
        additionalProperties: false
      },
      async ejecutar(input) {
        const { actualizarProducto } = await gateway.consultar(`mutation($i: ActualizarProductoInput!) {
          actualizarProducto(input: $i) { id nombreComercial stockMinimo requiereReceta }
        }`, { i: input });
        return { mensaje: "Producto actualizado", ...actualizarProducto };
      }
    }
  ];

  const porNombre = new Map(herramientas.map(h => [h.name, h]));

  return {
    /** Definiciones públicas (formato MCP tools/list). */
    listar: () => herramientas.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    existe: (nombre) => porNombre.has(nombre),
    async ejecutar(nombre, args = {}) {
      const h = porNombre.get(nombre);
      if (!h) {
        const err = new Error(`Herramienta desconocida: ${nombre}`);
        err.codigo = "HERRAMIENTA_DESCONOCIDA";
        throw err;
      }
      validar(h.inputSchema, args ?? {});
      return h.ejecutar(args ?? {});
    }
  };
}

/** Validación mínima del inputSchema (requeridos, tipos y propiedades desconocidas). */
function validar(schema, args) {
  if (typeof args !== "object" || Array.isArray(args)) throw new Error("Los argumentos deben ser un objeto");
  for (const req of schema.required ?? []) {
    if (args[req] === undefined || args[req] === "") throw new Error(`Falta el argumento obligatorio '${req}'`);
  }
  for (const [clave, valor] of Object.entries(args)) {
    const prop = schema.properties?.[clave];
    if (!prop) {
      if (schema.additionalProperties === false) throw new Error(`Argumento no reconocido '${clave}'`);
      continue;
    }
    const tipo = prop.type === "integer" ? (Number.isInteger(valor) ? "integer" : typeof valor) : typeof valor;
    if (prop.type && tipo !== prop.type && !(prop.type === "number" && typeof valor === "number")) {
      throw new Error(`'${clave}' debe ser de tipo ${prop.type}`);
    }
    if (prop.enum && !prop.enum.includes(valor)) throw new Error(`'${clave}' debe ser uno de: ${prop.enum.join(", ")}`);
  }
}

module.exports = { definir, buscarProducto, normalizar };
