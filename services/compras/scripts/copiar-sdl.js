// tsc no copia archivos que no son .ts: el SDL del subgrafo se lee en runtime
// desde __dirname, así que hay que dejarlo junto al .js compilado.
const fs = require("fs");
const path = require("path");

const destino = process.argv[2] || "dist";
const origen = path.join(__dirname, "..", "src", "infrastructure", "graphql", "compras.graphql");
const base = destino === "dist" ? destino : path.join(destino, "src");
const salida = path.join(__dirname, "..", base, "infrastructure", "graphql", "compras.graphql");

fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.copyFileSync(origen, salida);
