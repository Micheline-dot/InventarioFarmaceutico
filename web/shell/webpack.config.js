const HtmlWebpackPlugin = require("html-webpack-plugin");
const { ModuleFederationPlugin } = require("webpack").container;
const path = require("path");

module.exports = {
  entry: "./src/index.js",
  mode: "development",
  devServer: {
    port: 3001,
    historyApiFallback: true,
    headers: {
      "Access-Control-Allow-Origin": "*"
    }
  },
  module: {
    rules: [
      {
        test: /\.(js|jsx)$/,
        exclude: /node_modules/,
        use: {
          loader: "babel-loader",
          options: {
            presets: ["@babel/preset-env", "@babel/preset-react"]
          }
        }
      },
      {
        test: /\.css$/,
        use: ["style-loader", "css-loader"]
      }
    ]
  },
  plugins: [
    new ModuleFederationPlugin({
      name: "shell",
      remotes: {
        mf_ventas: "mf_ventas@http://localhost:3002/remoteEntry.js",
        mf_inventario: "mf_inventario@http://localhost:4200/remoteEntry.js",
        mf_productos: "mf_productos@http://localhost:3003/remoteEntry.js"
      },
      shared: {
        react: { singleton: true, requiredVersion: "^18.2.0", eager: false },
        "react-dom": { singleton: true, requiredVersion: "^18.2.0", eager: false }
      }
    }),
    new HtmlWebpackPlugin({
      template: "./public/index.html"
    })
  ],
  resolve: {
    extensions: [".js", ".jsx"]
  }
};
