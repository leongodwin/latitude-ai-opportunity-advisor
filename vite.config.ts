import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // PDF/Office render checks can hold exclusive file locks on Windows.
    watch: { ignored: ['**/.tmp/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.tmp/**'] },
    proxy: {
      '/api': process.env.LATITUDE_API_PROXY_TARGET ?? 'http://127.0.0.1:3001',
    },
  },
  build: {
    // Match tsconfig.app.json so PDF.js can keep native private fields and methods.
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-icons'
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'vendor-react'
          }
        },
      },
    },
  },
})
