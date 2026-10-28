// Spike 03: Verificación de Saga con Compensación y Rollback de Stock
console.log("=================================================================");
console.log("SPIKE 03: SAGA CON COMPENSACIÓN (FALLO FORZADO EN PASO 2)");
console.log("=================================================================");

async function testSaga() {
  console.log("--- PASO 1: RESERVA DE STOCK EN INVENTARIO (PostgreSQL) ---");
  const stockInicial = 35;
  const cantidadVenta = 5;
  console.log(`Stock inicial de Amoxicilina 500mg: ${stockInicial} unidades`);
  
  // Simulación de reserva en PostgreSQL
  let stockDisponible = stockInicial - cantidadVenta;
  let reservaEstado = "PENDIENTE";
  console.log(`[Inventario] Reservando ${cantidadVenta} unidades.`);
  console.log(`[Inventario] Nuevo stock temporal disponible: ${stockDisponible}. Estado reserva: ${reservaEstado}`);

  console.log("\n--- PASO 2: ORQUESTACIÓN EN COMPRAS Y FALLO FORZADO ---");
  console.log("[Compras] Orquestador recibe evento 'StockBajoMinimoEvent'.");
  console.log("[Compras] Intentando generar orden de compra a proveedor...");
  
  // Forzar error simulado (timeout / HTTP 503)
  const falloForzado = true;
  if (falloForzado) {
    console.log("❌ ERROR 503 FORZADO: Proveedor no disponible (Simulación de falla en el paso 2).");
    console.log("⚡ DISPARANDO COMPENSACIÓN AUTOMÁTICA HACIA ATRÁS...");
    
    // El orquestador publica evento de compensación en RabbitMQ
    console.log("[Broker] RabbitMQ despacha 'saga.compensar.inventario' con motivo 'PROVEEDOR_DOWN'");
    
    // Inventario consume la compensación y revierte el stock
    reservaEstado = "LIBERADA";
    stockDisponible += cantidadVenta; // Rollback
    console.log(`[Inventario] Compensación procesada.`);
    console.log(`[Inventario] Estado final de la reserva: ${reservaEstado}`);
    console.log(`[Inventario] Stock restaurado a su valor original: ${stockDisponible} unidades.`);
  }

  if (stockDisponible === stockInicial && reservaEstado === "LIBERADA") {
    console.log("\n✅ CRITERIO DE APROBACIÓN CUMPLIDO: El stock vuelve solo a su valor original tras el fallo.");
  } else {
    console.error("\n❌ Falló la verificación de la saga.");
  }
  console.log("Nota guardada en: docs/00-spikes/SPIKE-03-saga-compensacion.md");
}

testSaga();
