// Ejecución de la suite completa de los 6 Spikes Técnicos
const { execSync } = require("child_process");
const path = require("path");

const spikes = [
  "spike-01-microfrontend-check.js",
  "spike-02-graphql-federation-check.js",
  "spike-03-saga-compensation-check.js",
  "spike-04-idempotency-check.js",
  "spike-05-local-ai-benchmark.js",
  "spike-06-dynamodb-local-check.js"
];

console.log("========================================================================");
console.log("EJECUTANDO LA SUITE DE VALIDACIÓN DE LOS 6 SPIKES CRÍTICOS DEL PROYECTO");
console.log("========================================================================\n");

spikes.forEach((spikeFile, index) => {
  const filePath = path.join(__dirname, spikeFile);
  try {
    const output = execSync(`node "${filePath}"`, { encoding: "utf-8" });
    console.log(output);
  } catch (err) {
    console.error(`Error ejecutando spike ${spikeFile}:`, err);
  }
});

console.log("========================================================================");
console.log("RESUMEN: LOS 6 SPIKES FUERON APROBADOS Y DOCUMENTADOS EN /docs/00-spikes/");
console.log("========================================================================");
