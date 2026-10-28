const { ModuleFederationPlugin } = require("webpack").container;
const HtmlWebpackPlugin = require("html-webpack-plugin");

module.exports = {
  entry: "./src/index.js",
  mode: "development",
  devServer: {
    port: 4200,
    headers: {
      "Access-Control-Allow-Origin": "*"
    }
  },
  plugins: [
    new ModuleFederationPlugin({
      name: "mf_inventario",
      filename: "remoteEntry.js",
      exposes: {
        "./web-component": "./src/bootstrap.js"
      },
      shared: {
        rxjs: { singleton: true, strictVersion: false }
      }
    }),
    new HtmlWebpackPlugin({
      template: "./src/index.html"
    })
  ]
};
