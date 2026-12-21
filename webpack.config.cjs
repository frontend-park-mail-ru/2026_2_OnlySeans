const webpack = require('webpack');
const ServiceWorkerPlugin = require('./build/ServiceWorkerPlugin.cjs');
const path = require('node:path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const MinimizerPlugin = require('minimizer-webpack-plugin');

module.exports = (_, argv) => {
  const production = argv.mode === 'production';

  return {
    entry: './src/main.ts',
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: 'assets/[name].[contenthash].js',
      assetModuleFilename: 'assets/[name].[contenthash][ext]',
      publicPath: '/',
      clean: true
    },
    resolve: {
      extensions: ['.ts', '.js'],
      extensionAlias: { '.js': ['.ts', '.js'] },
      alias: { handlebars: 'handlebars/dist/handlebars.js' }
    },
    optimization: {
      minimizer: [
        '...',
        new MinimizerPlugin({
          test: /\.css$/i,
          minify: MinimizerPlugin.cssnanoMinify
        }),
        new MinimizerPlugin({
          test: /\.(jpe?g|png)$/i,
          minify: {
            implementation: MinimizerPlugin.sharpMinify,
            options: {
              encodeOptions: {
                jpeg: { quality: 82, mozjpeg: true },
                png: { compressionLevel: 9, palette: true, quality: 90 }
              }
            }
          }
        })
      ],
      splitChunks: {
        cacheGroups: {
          mapLibre: {
            test: /[\\/]maplibre-gl[\\/]dist[\\/]maplibre-gl\.mjs$/,
            chunks: 'async',
            name: 'maplibre',
            enforce: true
          }
        }
      }
    },
    module: {
      rules: [
        {
          test: /\.[cm]?[jt]s$/,
          exclude: /node_modules/,
          type: 'javascript/auto',
          use: 'babel-loader'
        },
        {
          test: /\.css$/,
          use: [
            production ? MiniCssExtractPlugin.loader : 'style-loader',
            'css-loader',
            path.resolve(__dirname, 'build/postcss-loader.cjs')
          ]
        },
        { test: /\.hbs$/, type: 'asset/source' },
        { test: /[\\/]maplibre-gl[\\/]dist[\\/]maplibre-gl\.mjs$/, parser: { url: false } },
        {
          test: /maplibre-gl-worker\.mjs$/,
          type: 'asset/resource',
          generator: { filename: 'assets/maplibre-worker.[contenthash].js' }
        },
        { test: /\.geojson$/, type: 'asset/resource' },
        { test: /\.(svg|png|jpe?g|webp|gif|woff2?|mp4|webm|mp3)$/, type: 'asset/resource' }
      ]
    },
    plugins: [
      new webpack.DefinePlugin({ __SW_ENABLED__: JSON.stringify(production) }),
      ...(production ? [new ServiceWorkerPlugin()] : []),
      new HtmlWebpackPlugin({ template: './index.html', scriptLoading: 'defer' }),
      new MiniCssExtractPlugin({ filename: 'assets/[name].[contenthash].css' })
    ],
    devtool: production ? false : 'source-map',
    devServer: {
      host: '127.0.0.1',
      port: 3000,
      historyApiFallback: true,
      proxy: [
        {
          context: ['/api/discussions/ws'],
          target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080',
          ws: true,
          pathRewrite: { '^/api': '' }
        },
        {
          context: ['/api', '/static', '/avatars'],
          target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080',
          changeOrigin: false,
          pathRewrite: { '^/api(?=/|$)': '' }
        }
      ]
    },
    performance: {
      maxEntrypointSize: 650000,
      maxAssetSize: 650000,
      assetFilter: (filename) => !/(?:\.map$|^assets\/(?:maplibre\.|world-countries\.))/.test(filename)
    }
  };
};
