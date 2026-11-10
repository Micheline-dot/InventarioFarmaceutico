/**
 * Agente de consultas en lenguaje natural sobre las herramientas MCP.
 *
 * Dos intérpretes con el mismo contrato:
 *
 *  - "reglas": reconoce la intención por palabras clave en español y elige UNA
 *    herramienta. Determinista, sin red ni costo; siempre disponible.
 *  - "claude": la API de Claude con tool use decide qué herramientas llamar (puede
 *    encadenar varias) y redacta la respuesta. Se activa si hay credenciales
 *    (ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN) o AGENTE_MODO=claude.
 *
 * En ambos casos los datos salen de las herramientas reales; el modelo nunca
 * inventa cifras porque solo ve lo que las herramientas devuelven.
 */
const { normalizar } = require("./herramientas");

const MODELO = process.env.AGENTE_MODELO || "claude-opus-5-5";
const MAX_ITERACIONES = 6;
const HERRAMIENTAS_CON_EFECTOS = new Set(["generar_orden_reposicion", "crear_producto_catalogo", "actualizar_producto_catalogo"]);

const SISTEMA = `Eres el asistente de inventario de una cadena de farmacias. Respondes en español, de forma breve y concreta, a gerentes y cajeros.
Usa las herramientas para obtener cualquier dato: stock, lotes, ventas, órdenes, sagas o pronósticos. No inventes cifras; si una herramienta falla o no encuentra el producto, dilo.
Distingue stock total de stock vendible: los lotes vencidos no se pueden vender.
Las herramientas que crean o modifican datos (órdenes de reposición, alta o edición de productos) solo se usan si el usuario lo pide de forma explícita.`;

/** Intérprete por reglas: texto → { herramienta, argumentos }. */
function interpretarPorReglas(texto) {
  const t = normalizar(texto);
  const numero = (re, porDefecto) => {
    const m = t.match(re);
    return m ? Number(m[1]) : porDefecto;
  };
  const diasMencionados = numero(/(\d+)\s*dias?/, undefined);

  if (/\bsaga\b|estado de la venta/.test(t)) {
    const id = texto.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (id) return { herramienta: "estado_saga_venta", argumentos: { ventaId: id[0] } };
  }
  if (/venc|caduc|expir/.test(t)) {
    return { herramienta: "lotes_por_vencer", argumentos: { dias: diasMencionados ?? 30 } };
  }
  if (/(bajo|debajo).*(minimo)|reponer|stock critico|faltan|agotad/.test(t)) {
    return { herramienta: "productos_bajo_stock_minimo", argumentos: {} };
  }
  if (/orden(es)? de compra|proveedor|pedidos? a/.test(t)) {
    return { herramienta: "listar_ordenes_compra_recientes", argumentos: { dias: diasMencionados ?? 7 } };
  }
  const producto = extraerProducto(t);
  if (/pronostic|prevision|proyecc|demanda|cuant[oa]s? (se )?vender/.test(t) && producto) {
    return { herramienta: "pronosticar_demanda", argumentos: { producto, dias: diasMencionados ?? 14 } };
  }
  if (/stock|cuant[oa]s? (hay|queda)|existencia|inventario de|lotes? de|disponib/.test(t) && producto) {
    return { herramienta: "consultar_stock_medicamento", argumentos: { producto } };
  }
  // Caja del día: "hoy", "ayer", "efectivo", "QR", "cierre de caja", "forma de pago".
  if (/\bhoy\b|\bayer\b|\bcaja\b|efectivo|\bqr\b|cierre|forma de pago|del dia/.test(t) && !diasMencionados) {
    const fecha = /\bayer\b/.test(t)
      ? new Date(Date.now() - 28 * 3600 * 1000).toISOString().slice(0, 10)   // ayer en hora de Bolivia (UTC-4)
      : undefined;
    return { herramienta: "caja_del_dia", argumentos: fecha ? { fecha } : {} };
  }
  if (/venta|factur|recaud|ingreso|reporte|resumen|vendi/.test(t)) {
    const dias = diasMencionados ?? (/\bmes\b/.test(t) ? 30 : 7);
    return { herramienta: "reporte_ventas_semanales", argumentos: { dias } };
  }
  if (producto) {
    return { herramienta: "consultar_stock_medicamento", argumentos: { producto } };
  }
  return null;
}

const PALABRAS_VACIAS = new Set(("de del la el los las un una que cual cuanto cuanta cuantos cuantas hay queda quedan stock tiene tenemos " +
  "dame dime muestrame quiero saber sobre para por con en y o lotes lote pronostico pronosticar demanda prevision proyeccion " +
  "disponible disponibles existencias inventario proximos dias semana mes vender venderemos se va a me " +
  "hola buenas buenos dias tardes noches gracias ayuda ayudame favor puedes podrias").split(" "));

function extraerProducto(t) {
  const palabras = t.replace(/[¿?¡!.,;:]/g, " ").split(/\s+/).filter(w => w && !PALABRAS_VACIAS.has(w) && !/^\d+$/.test(w));
  return palabras.length ? palabras.join(" ") : null;
}

function crearAgente({ herramientas, anthropicFactory, entorno = process.env }) {
  const usarClaude = entorno.AGENTE_MODO === "claude" ||
    (entorno.AGENTE_MODO !== "reglas" && Boolean(entorno.ANTHROPIC_API_KEY || entorno.ANTHROPIC_AUTH_TOKEN));
  let cliente = null;

  async function consultarConReglas(texto) {
    const intencion = interpretarPorReglas(texto);
    if (!intencion) {
      return {
        origen: "reglas",
        respuesta: "No entendí la consulta. Pruebe, por ejemplo: «reporte de ventas de la semana», «stock de amoxicilina», «lotes por vencer» o «productos bajo el mínimo».",
        herramientas: []
      };
    }
    const datos = await herramientas.ejecutar(intencion.herramienta, intencion.argumentos);
    return { origen: "reglas", herramientas: [{ nombre: intencion.herramienta, argumentos: intencion.argumentos }], datos };
  }

  /**
   * Bucle manual de tool use: la conversación se reenvía completa en cada
   * vuelta y el contenido del asistente se agrega tal cual (incluidos sus
   * bloques de razonamiento) para mantener el hilo.
   */
  async function consultarConClaude(texto) {
    if (!cliente) cliente = anthropicFactory();
    const tools = herramientas.listar().map(h => ({ name: h.name, description: h.description, input_schema: h.inputSchema }));
    const mensajes = [{ role: "user", content: texto }];
    const usadas = [];
    let ultimosDatos;

    for (let i = 0; i < MAX_ITERACIONES; i++) {
      const respuesta = await cliente.beta.messages.create({
        model: MODELO,
        max_tokens: 16000,
        system: SISTEMA,
        tools,
        messages: mensajes,
        // Consulta tipo chat: esfuerzo bajo basta y reduce latencia y costo.
        output_config: { effort: "low" },
        // Si un clasificador de seguridad rechaza la consulta, la API la
        // reintenta en otro modelo dentro de la misma llamada.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default"
      });

      if (respuesta.stop_reason === "refusal") {
        return { origen: "claude", modelo: respuesta.model, respuesta: "La consulta fue rechazada por las políticas de seguridad del modelo.", herramientas: usadas };
      }

      mensajes.push({ role: "assistant", content: respuesta.content });

      if (respuesta.stop_reason === "pause_turn") continue;

      const llamadas = respuesta.content.filter(b => b.type === "tool_use");
      if (respuesta.stop_reason !== "tool_use" || llamadas.length === 0) {
        const textoFinal = respuesta.content.filter(b => b.type === "text").map(b => b.text).join("\n").trim();
        const truncado = respuesta.stop_reason === "max_tokens" ? " (respuesta truncada)" : "";
        return { origen: "claude", modelo: respuesta.model, respuesta: textoFinal + truncado, herramientas: usadas, datos: ultimosDatos };
      }

      // Todas las respuestas de herramientas van en un único mensaje de usuario.
      const resultados = await Promise.all(llamadas.map(async (llamada) => {
        usadas.push({ nombre: llamada.name, argumentos: llamada.input });
        try {
          const datos = await herramientas.ejecutar(llamada.name, llamada.input);
          ultimosDatos = datos;
          return { type: "tool_result", tool_use_id: llamada.id, content: JSON.stringify(datos) };
        } catch (e) {
          return { type: "tool_result", tool_use_id: llamada.id, content: `Error: ${e.message}`, is_error: true };
        }
      }));
      mensajes.push({ role: "user", content: resultados });
    }

    return { origen: "claude", respuesta: "Se alcanzó el límite de pasos sin una respuesta final.", herramientas: usadas, datos: ultimosDatos };
  }

  return {
    modo: usarClaude ? "claude" : "reglas",
    herramientasConEfectos: HERRAMIENTAS_CON_EFECTOS,
    async consultar(texto) {
      if (!texto || !String(texto).trim()) throw new Error("La consulta está vacía");
      if (!usarClaude) return consultarConReglas(texto);
      try {
        return await consultarConClaude(texto);
      } catch (e) {
        // Sin conexión con la API (o credenciales inválidas): se responde con
        // el intérprete local y se informa el motivo, en vez de fallar.
        const r = await consultarConReglas(texto);
        return { ...r, aviso: `Claude no disponible (${e.message}); se usó el intérprete por reglas.` };
      }
    }
  };
}

function anthropicPorDefecto() {
  const sdk = require("@anthropic-ai/sdk");
  const Anthropic = sdk.default ?? sdk.Anthropic ?? sdk;
  return new Anthropic();
}

module.exports = { crearAgente, interpretarPorReglas, anthropicPorDefecto, MODELO };
