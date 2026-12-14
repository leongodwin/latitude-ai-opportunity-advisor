import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function applicationServer(): Plugin {
  let closeApplication: (() => Promise<void>) | undefined
  return {
    name: 'latitude-application-server',
    apply: 'serve',
    async configureServer(viteServer) {
      if (process.env.LATITUDE_API_PROXY_TARGET) return
      const application = await viteServer.ssrLoadModule('/server/index.ts')
      closeApplication = application.closeApplication
      try {
        const app = await application.startApplication({ listen: false })
        viteServer.middlewares.use((request, response, next) => {
          if (request.url === '/api' || request.url?.startsWith('/api/')) {
            app(request, response, next)
          } else {
            next()
          }
        })
        viteServer.config.logger.info('Latitude API ready inside the preview')
      } catch (error) {
        await closeApplication?.()
        closeApplication = undefined
        throw error
      }
    },
    async closeBundle() {
      await closeApplication?.()
      closeApplication = undefined
    },
  }
}

export default defineConfig({
  plugins: [react(), applicationServer()],
  server: {
    // PDF/Office render checks can hold exclusive file locks on Windows.
    watch: { ignored: ['**/.tmp/**', '**/pgdata-latitude*/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.tmp/**'] },
    proxy: process.env.LATITUDE_API_PROXY_TARGET
      ? { '/api': process.env.LATITUDE_API_PROXY_TARGET }
      : undefined,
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
