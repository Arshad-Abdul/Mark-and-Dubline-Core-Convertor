import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const apiProxy = {
  '/api': {
    target: 'http://localhost:4000',
    changeOrigin: true,
    timeout: 120000,
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5176,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    host: true,
    port: 5176,
    proxy: apiProxy,
  },
})
