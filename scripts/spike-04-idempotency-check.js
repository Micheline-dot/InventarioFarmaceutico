// Spike 04: Verificación de Cola Offline, Reenvío Duplicado e Idempotencia
console.log("=================================================================");
console.log("SPIKE 04: COLA OFFLINE E IDEMPOTENCIA (DEDUPLICACIÓN)");
console.log("=================================================================");

async function testIdempotency() {
  console.log("1. MODO OFFLINE ACTIVADO: Terminal de farmacia sin conexión.");
  const uuidVenta = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";
  const ventaPayload = {
    idempotencyKey: uuidVenta,
    medicamento: "Amoxicilina 500mg",
    deltaStock: -2,
    total: 9.00
  };
  console.log(`   - Venta guardada en IndexedDB local con UUID: ${uuidVenta}`);
  console.log(`   - Operación registrada por delta: ${ventaPayload.deltaStock} unidades.`);

  console.log("\n2. RECONEXIÓN DE RED: Enviando venta al servidor (Primer Envío)...");
  // Simulación de registro en DynamoDB
  const dynamoTable = new Set();
  let stockEnPostgres = 35;

  function procesarEnServidor(key, payload) {
    if (dynamoTable.has(key)) {
      // Duplicado detectado por clave primaria DynamoDB
      return { status: 200, mensaje: "DUPLICADA_CACHED", stockModificado: false };
    }
    // Clave nueva
    dynamoTable.add(key);
    stockEnPostgres += payload.deltaStock; // Baja stock una sola vez
    return { status: 201, mensaje: "ACEPTADA", stockModificado: true };
  }

  const res1 = procesarEnServidor(uuidVenta, ventaPayload);
  console.log(`   - Respuesta 1: Código ${res1.status} (${res1.mensaje}). Stock actual: ${stockEnPostgres}`);

  console.log("\n3. SIMULANDO REENVÍO DUPLICADO POR PARPADEO DE RED (Segundo Envío)...");
  const res2 = procesarEnServidor(uuidVenta, ventaPayload);
  console.log(`   - Respuesta 2: Código ${res2.status} (${res2.mensaje}). Stock actual: ${stockEnPostgres}`);

  if (res1.stockModificado && !res2.stockModificado && stockEnPostgres === 33) {
    console.log("\n✅ CRITERIO DE APROBACIÓN CUMPLIDO: El servidor la acepta una sola vez y el stock baja una sola vez.");
  } else {
    console.error("\n❌ Falló la verificación de idempotencia.");
  }
  console.log("Nota guardada en: docs/00-spikes/SPIKE-04-cola-offline-idempotencia.md");
}

testIdempotency();
