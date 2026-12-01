import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import pkg from './package.json' with { type: 'json' }

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  return {
    plugins: [vue(), vuetify({ autoImport: true })],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    // host: true = listen on every network interface, so phones on the same Wi-Fi can open it
    preview: { host: true, port: 3000 },
    server: {
      host: true,
      port: 3000,
      proxy: env.VITE_API_PROXY_TARGET
        ? {
            '/api': {
              target: env.VITE_API_PROXY_TARGET,
              changeOrigin: true,
              // The API rejects (403) any request carrying an Origin header it doesn't allow,
              // and browsers always send one on POST, so drop it when proxying.
              configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
            },
          }
        : undefined,
    },
  }
})
