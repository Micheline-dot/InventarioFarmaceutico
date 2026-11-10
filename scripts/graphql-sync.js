#!/usr/bin/env node
/**
 * Sincroniza los SDL de los subgrafos con contracts/graphql/.
 *
 * La fuente de verdad de cada subgrafo es el archivo que el propio servicio
 * sirve en runtime. contracts/graphql/ guarda una copia para que la composición
 * del supergrafo (rover) y la documentación trabajen sobre el mismo contrato.
 *
 *   node scripts/graphql-sync.js          copia servicio → contrato
 *   node scripts/graphql-sync.js --check  falla (exit 1) si alguno diverge
 *
 * Antes eran archivos mantenidos a mano por separado: si divergían, el
 * supergrafo prometía campos que ningún resolver podía satisfacer.
 */
const fs = require("fs");
const path = require("path");

const raiz = path.join(__dirname, "..");
const SUBGRAFOS = {
  inventario: "services/inventario/src/main/resources/graphql/schema.graphqls",
  ventas: "services/ventas/app/Infrastructure/Http/GraphQL/schema/ventas.graphql",
  compras: "services/compras/src/infrastructure/graphql/compras.graphql"
};

const normalizar = (s) => s.replace(/\r\n/g, "\n").trimEnd() + "\n";
const soloComprobar = process.argv.includes("--check");
let divergencias = 0;

for (const [nombre, origenRel] of Object.entries(SUBGRAFOS)) {
  const origen = normalizar(fs.readFileSync(path.join(raiz, origenRel), "utf8"));
  const destino = path.join(raiz, "contracts", "graphql", `${nombre}.graphql`);
  const actual = fs.existsSync(destino) ? normalizar(fs.readFileSync(destino, "utf8")) : "";

  if (origen === actual) {
    console.log(`  ✔ ${nombre}: contrato al día`);
    continue;
  }
  if (soloComprobar) {
    console.error(`  ✘ ${nombre}: contracts/graphql/${nombre}.graphql difiere de ${origenRel}`);
    divergencias++;
  } else {
    fs.writeFileSync(destino, origen);
    console.log(`  ↻ ${nombre}: contrato actualizado desde ${origenRel}`);
  }
}

if (divergencias > 0) {
  console.error("\nEjecuta `npm run graphql:compose` para sincronizar y recomponer el supergrafo.");
  process.exit(1);
}
