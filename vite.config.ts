import { appendFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// https://vitejs.dev/config/

const performanceTelemetry: Plugin = {
   name: 'game-performance-telemetry',
   configureServer(server) {
      server.middlewares.use('/__perf', (req, res) => {
         if (req.method !== 'POST') {
            res.statusCode = 405
            res.end()
            return
         }
         let body = ''
         req.setEncoding('utf8')
         req.on('data', (chunk: string) => { body += chunk })
         req.on('end', () => {
            try {
               const report = JSON.parse(body)
               appendFileSync('/tmp/medieval-game-perf.log', `[GAME PERF] ${JSON.stringify(report)}\n`)
               server.config.logger.info(`[GAME PERF] ${JSON.stringify(report)}`)
               res.statusCode = 204
               res.end()
            } catch {
               res.statusCode = 400
               res.end('Invalid JSON')
            }
         })
      })
   },
}

export default defineConfig({
    base: '/Medieval/',
    assetsInclude: ['**/*.gltf', '**/*.glb', '**/*.hdr'],
    resolve: { tsconfigPaths: true },
    plugins: [react(), tailwindcss(), performanceTelemetry],
    server: {
        port: 3333,
    },
})
