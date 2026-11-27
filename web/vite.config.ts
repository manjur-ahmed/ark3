import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the control API is proxied, so the session cookie is
// same-origin (httpOnly, SameSite=Strict) and the browser never holds a
// readable credential.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/auth': 'http://127.0.0.1:3000',
      '/control': 'http://127.0.0.1:3000',
    },
  },
})
