import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const chrome =
    process.env.CHROME_PATH ??
    [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,
        Bun.which('google-chrome'),
        Bun.which('chromium'),
        Bun.which('chromium-browser'),
    ].find((candidate) => candidate && Bun.file(candidate).size > 0)
if (!chrome) throw new Error('Install Chrome or Chromium, or set CHROME_PATH.')

const root = fileURLToPath(new URL('../', import.meta.url))
const output = join(root, 'src/assets/actor-thumbnails')
const profile = await mkdtemp(join(tmpdir(), 'medieval-thumbnails-'))
const route = `/__actor-thumbnails-${randomUUID()}`
const result = Promise.withResolvers()
let server
let browser
let timeout

try {
    server = await createServer({
        root,
        server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
        plugins: [
            {
                name: 'capture-actor-thumbnails',
                configureServer(vite) {
                    vite.middlewares.use(async (request, response, next) => {
                        if (request.url !== vite.config.base.slice(0, -1) + route)
                            return next()
                        if (request.method === 'GET') {
                            response.setHeader('Content-Type', 'text/html')
                            response.end(
                                `<!doctype html><meta charset="utf-8"><script type="module" src="${vite.config.base}src/debug/generateActorThumbnails.ts"></script>`,
                            )
                        } else if (request.method === 'POST') {
                            try {
                                const chunks = []
                                for await (const chunk of request) chunks.push(chunk)
                                result.resolve(
                                    JSON.parse(Buffer.concat(chunks).toString()),
                                )
                                response.end('OK')
                            } catch (error) {
                                result.reject(error)
                                response.statusCode = 400
                                response.end()
                            }
                        } else next()
                    })
                },
            },
        ],
    })
    await server.listen()
    const { port } = server.httpServer.address()
    browser = Bun.spawn(
        [
            chrome,
            '--headless',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--disable-background-networking',
            '--no-first-run',
            `--user-data-dir=${profile}`,
            `http://127.0.0.1:${port}${server.config.base.slice(0, -1)}${route}`,
        ],
        { stdout: 'ignore', stderr: 'ignore' },
    )
    const { images, error } = await Promise.race([
        result.promise,
        browser.exited.then((code) => {
            throw new Error(`Chrome exited with code ${code}`)
        }),
        new Promise((_, reject) => {
            timeout = setTimeout(
                () => reject(new Error('Thumbnail capture timed out.')),
                120_000,
            )
        }),
    ])
    if (error) throw new Error(error)
    const entries = Object.entries(images)
    await mkdir(output, { recursive: true })
    await Promise.all(
        entries.map(([type, png]) => {
            if (!/^[a-zA-Z]+$/.test(type)) throw new Error(`Invalid actor type ${type}`)
            return writeFile(join(output, `${type}.png`), Buffer.from(png, 'base64'))
        }),
    )
    console.log(`Generated ${entries.length} thumbnails in src/assets/actor-thumbnails.`)
} finally {
    clearTimeout(timeout)
    browser?.kill()
    await browser?.exited
    await server?.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
