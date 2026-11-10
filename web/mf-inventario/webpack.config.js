const path = require("path");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const { ModuleFederationPlugin } = require("webpack").container;

module.exports = (_env, argv) => ({
  entry: "./src/main.ts",
  mode: argv.mode || "development",
  devtool: argv.mode === "production" ? false : "source-map",
  output: {
    path: path.resolve(__dirname, "dist"),
    // "auto": los chunks se piden al origen del remoto (4200), no al del shell.
    publicPath: "auto",
    clean: true
  },
  resolve: { extensions: [".ts", ".js", ".mjs"] },
  module: {
    rules: [
      { test: /\.ts$/, loader: "ts-loader", options: { transpileOnly: true } },
      // Los paquetes de Angular se distribuyen como ESM (.mjs) con imports sin extensión.
      { test: /\.m?js$/, resolve: { fullySpecified: false } }
    ]
  },
  devServer: {
    port: 4200,
    headers: { "Access-Control-Allow-Origin": "*" }
  },
  plugins: [
    new ModuleFederationPlugin({
      name: "mf_inventario",
      filename: "remoteEntry.js",
      exposes: { "./web-component": "./src/web-component.ts" }
      // Angular no se comparte con el shell React: el remoto trae su propio
      // runtime y queda aislado detrás del Custom Element.
    }),
    new HtmlWebpackPlugin({ template: "./src/index.html" })
  ],
  performance: { hints: false }
});
