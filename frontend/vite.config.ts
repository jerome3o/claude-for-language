import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import fs from 'fs'
import { createRequire } from 'module'

/**
 * Stroke-order data for handwriting practice (docs/STROKE_ORDER.md).
 * hanzi-writer-data ships one JSON per character, named by the character
 * itself; we serve them as /strokes/<code point in hex>.json (ASCII URLs), with
 * the Arphic Public License beside them as the licence requires. Not precached
 * by the service worker — the app fetches a character when it is first written
 * and keeps it in IndexedDB (services/strokeData.ts).
 */
function strokeDataPlugin(): Plugin {
  let dataDir: string | null | undefined
  const findDataDir = (): string | null => {
    if (dataDir !== undefined) return dataDir
    try {
      dataDir = path.dirname(createRequire(import.meta.url).resolve('hanzi-writer-data/package.json'))
    } catch {
      dataDir = null
    }
    return dataDir
  }
  const sourceFor = (dir: string, name: string): string | null => {
    if (name === 'ARPHICPL.TXT') return path.join(dir, name)
    const m = /^([0-9a-f]{2,6})\.json$/.exec(name)
    if (!m) return null
    return path.join(dir, `${String.fromCodePoint(parseInt(m[1], 16))}.json`)
  }
  let outDir = 'dist'
  return {
    name: 'stroke-data',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/strokes/', (req, res) => {
        const dir = findDataDir()
        const name = (req.url || '').replace(/^\//, '').split('?')[0]
        const file = dir ? sourceFor(dir, name) : null
        if (!file || !fs.existsSync(file)) {
          res.statusCode = 404
          res.end('not found')
          return
        }
        res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8')
        fs.createReadStream(file).pipe(res)
      })
    },
    writeBundle() {
      const dir = findDataDir()
      if (!dir) {
        this.warn('hanzi-writer-data is not installed — handwriting practice will have no stroke data')
        return
      }
      const out = path.join(outDir, 'strokes')
      fs.mkdirSync(out, { recursive: true })
      let count = 0
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.json') || f === 'package.json') continue
        const ch = f.slice(0, -5)
        const cp = ch.codePointAt(0)
        if (cp === undefined || String.fromCodePoint(cp) !== ch) continue
        fs.copyFileSync(path.join(dir, f), path.join(out, `${cp.toString(16)}.json`))
        count++
      }
      fs.copyFileSync(path.join(dir, 'ARPHICPL.TXT'), path.join(out, 'ARPHICPL.TXT'))
      this.info?.(`stroke data: ${count} characters → ${path.relative(process.cwd(), out)}`)
    },
  }
}

/**
 * 🤝 In-person games' guest page (docs/IN_PERSON_GAMES.md): a second entry, play.html, served at /play —
 * Cloudflare Pages serves /play from play.html; the dev server needs telling (it would hand /play to the app).
 */
function playPagePlugin(): Plugin {
  return {
    name: 'play-page',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/play\/?(\?|$)/.test(req.url)) req.url = '/play.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        // 🎉 Party games: the family's page (docs/PARTY_GAMES.md): /party → party.html (the token is in the fragment).
        if (req.url && /^\/party\/?(\?|$)/.test(req.url)) req.url = '/party.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        // 🔗 A video-call guest's page (docs/VIDEO_CALLS.md "Guest links"): /g → g.html (the token is in the fragment).
        if (req.url && /^\/g\/?(\?|$)/.test(req.url)) req.url = '/g.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        // 🌍 Name It: a public picture game (docs/NAME_IT.md): /name-it and /name-it/<id> → name-it.html (Pages: public/_redirects).
        if (req.url && /^\/name-it(\/[^/.?]*)?\/?(\?|$)/.test(req.url)) req.url = '/name-it.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        next();
      });
    },
    // No service worker on the guest page (the PWA plugin adds its register script to every page).
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.filename.endsWith('play.html') && !ctx.filename.endsWith('/party.html') && !ctx.filename.endsWith('/g.html') && !ctx.filename.endsWith('/name-it.html')) return html;
        return html.replace(/<script[^>]*id="vite-plugin-pwa:register-sw"[^>]*><\/script>/, '');
      },
    },
  }
}

/**
 * 🌍 Map quiz (docs/MAP_QUIZ.md): the public, no-account game is its own entry, maps.html. Cloudflare Pages serves
 * /maps from maps.html and /maps/<country> from maps/<country>.html — copies of it written here after the build, each
 * with its own title and link-preview tags (so a pasted link previews the right country). The dev server needs
 * telling (it would hand /maps to the app). No service worker is registered from these pages (a friend opening a
 * link never installs the whole app); for the app's own users the app's worker precaches them.
 */
function mapQuizPagesPlugin(): Plugin {
  let outDir = 'dist'
  return {
    name: 'map-quiz-pages',
    enforce: 'post',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/maps(\/[a-z]*)?\/?(\?|$)/.test(req.url)) req.url = '/maps.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '')
        next()
      })
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.filename.endsWith('/maps.html')) return html
        return html.replace(/<script[^>]*id="vite-plugin-pwa:register-sw"[^>]*><\/script>/, '')
      },
    },
    writeBundle() {
      const file = path.join(outDir, 'maps.html')
      if (!fs.existsSync(file)) return
      // Read as data: the config can't import TypeScript from outside frontend/ (tsc -b, tsconfig.node.json).
      const { origin: MAP_QUIZ_ORIGIN, home: MAP_QUIZ_HOME, countries: MAP_QUIZ_COUNTRIES } = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '../shared/map-quiz/countries.json'), 'utf8'),
      ) as { origin: string; home: { title: string; description: string }; countries: Array<{ id: string; title: string; description: string }> }
      const html = fs.readFileSync(file, 'utf8')
      fs.mkdirSync(path.join(outDir, 'maps'), { recursive: true })
      for (const c of MAP_QUIZ_COUNTRIES) {
        const swaps: Array<[string, string]> = [
          [`<title>${MAP_QUIZ_HOME.title}</title>`, `<title>${c.title}</title>`],
          [`content="${MAP_QUIZ_HOME.title}"`, `content="${c.title}"`],
          [`content="${MAP_QUIZ_HOME.description}"`, `content="${c.description}"`],
          [`"${MAP_QUIZ_ORIGIN}/maps"`, `"${MAP_QUIZ_ORIGIN}/maps/${c.id}"`],
          [`/map-quiz/og-maps.png`, `/map-quiz/og-${c.id}.png`],
        ]
        let out = html
        for (const [from, to] of swaps) {
          if (!out.includes(from)) throw new Error(`map-quiz-pages: maps.html has no ${from} (keep it in step with shared/map-quiz/countries.json)`)
          out = out.split(from).join(to)
        }
        fs.writeFileSync(path.join(outDir, 'maps', `${c.id}.html`), out)
      }
    },
  }
}

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  define: {
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    strokeDataPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      // + the audio lessons' music bed (docs/AUDIO_LESSONS.md "Music"), so it plays offline.
      includeAssets: ['favicon.svg', 'apple-touch-icon.svg', 'icon-192.svg', 'icon-512.svg', 'audio/lesson-music-v1.mp3', 'audio/clip-beat-cafe-v1.mp3', 'audio/clip-beat-nightbus-v1.mp3', 'audio/clip-beat-rain-v1.mp3'],
      manifest: false, // Use manifest.json in public folder
      workbox: {
        // .wasm is sql.js (SQLite) for the Anki export — precached so it works offline
        // gtcrn-*.bin is the 94 KB noise-cancelling network of a video call (docs/VIDEO_CALLS.md "Noise cancellation").
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}', '**/gtcrn-*.bin'],
        // 🥽 VR's Chinese font (docs/VR.md "Fonts"): ~100 Noto Sans SC slices, fetched only for the
        // characters a VR window draws — never precached for everyone; kept once fetched (below).
        // 🥽 VR worlds' physics (Rapier, ~2 MB with its wasm inlined, docs/VR_WORLDS.md): only for
        // whoever opens a world — kept once fetched (below), never precached for everyone.
        // 🔗 The video-call guest page (g.html) is never precached: a service worker must never serve it.
        // 🌍 The Map quiz's link-preview pictures are for chat apps, never needed offline. Name It (a public game,
        // docs/NAME_IT.md) is never precached at all: a link turned off must not live on in a service worker.
        globIgnores: ['**/noto-sans-sc-*.woff2', '**/react-three-rapier*.js', '**/g.html', '**/party.html', '**/map-quiz/og-*.png', '**/name-it*', '**/og/*.png'],
        // 🤝 The in-person guest page is its own document (play.html), never the app's shell.
        // 🔗 …and nor is the video-call guest page (g.html, /g), 🎉 nor the party games' (party.html, /party).
        // 🌍 …and the public Map quiz (maps.html, maps/<country>.html: precached, so they open offline).
        // Tested against the path WITH its ?query: chat apps add one to a shared link (?fbclid=…), so each allows it.
        navigateFallbackDenylist: [/^\/(play|party|g)(\/|\.html)?(\?.*)?$/, /^\/(maps|name-it)(\.html|\/.*)?(\?.*)?$/],
        // Web Push (call alerts): the push / notificationclick handlers — public/push-sw.js.
        importScripts: ['push-sw.js'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/noto-sans-sc-[^/]*\.woff2$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'vr-fonts',
              expiration: { maxEntries: 120, maxAgeSeconds: 180 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // VR worlds (docs/VR_WORLDS.md): the physics chunk, the sound effects / ambiences, the
            // world thumbnails and models — cached the first time a world opens, so it plays offline.
            urlPattern: /(\/assets\/react-three-rapier[^/]*\.js|\/vr\/(sfx|worlds)\/.+)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'vr-worlds',
              expiration: { maxEntries: 200, maxAgeSeconds: 180 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // 🌍 Map quiz (docs/MAP_QUIZ.md): a country's map data (hashed, so never stale), kept once fetched.
            urlPattern: /\/assets\/(china|india|usa|brazil|russia)-[\w-]+\.json$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-quiz',
              expiration: { maxEntries: 20, maxAgeSeconds: 365 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // 🗺️ China map's pictures (docs/GEOGRAPHY.md "Pictures"): never precached — each is kept once a place's card
            // has shown it. A changed picture gets a new file name.
            urlPattern: /\/geography\/photos\/[\w-]+\.webp$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'geography-photos',
              expiration: { maxEntries: 120, maxAgeSeconds: 365 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // API calls - network first with 10s timeout, fallback to cache
            // (Not a 🤝 in-person recording: owner-only media, never kept in a cache by URL. Never the 🔗 video-call
            // guest endpoints: they carry a guest credential and its invite link — nothing of them in any cache.
            // Never a 🌍 Name It game: turned off means gone, here too.
            // Never a chat's messages: an old answer would pass for the server's, "caught up" while offline;
            // the device has its own copy, services/chatThreadStore.ts.)
            urlPattern: /^.*\/api\/(?!audio|in-person-audio|guest-calls|party(?:\/|$)|name-it\/|conversations\/[^/?]+\/messages).*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              networkTimeoutSeconds: 10,
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Audio files - cache first, 30-day expiry. Not private media (docs/AUDIO.md "Private
            // media"; the prefixes of PRIVATE_MEDIA_PREFIXES in shared/media/access.ts — this function
            // is copied into the service worker, so it can't import them): those links carry a
            // credential and never go in a cache by URL; the app keeps its offline copy by R2 key
            // (services/audioCache.ts).
            urlPattern: ({ url }: { url: URL }) =>
              /\/api\/audio\//.test(url.pathname) && !/\/api\/audio\/(recordings|calls|note-uploads|lesson-notes|feedback|board-images)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'audio-cache',
              expiration: {
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
                maxEntries: 500,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
    // After the PWA plugin, so its register script can be taken off the guest page.
    playPagePlugin(),
    mapQuizPagesPlugin(),
  ],
  server: {
    // E2E on other ports (e2e/playwright.config.ts E2E_WEB_PORT / E2E_API_PORT).
    port: Number(process.env.VITE_DEV_PORT) || 3000,
    strictPort: !!process.env.VITE_DEV_PORT,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      // The app, and 🤝 the in-person guest page (docs/IN_PERSON_GAMES.md).
      // 🔗 …and the video-call guest page (docs/VIDEO_CALLS.md "Guest links"); 🎉 the party games' (docs/PARTY_GAMES.md).
      // 🌍 …and the public Map quiz (docs/MAP_QUIZ.md) and Name It (docs/NAME_IT.md).
      input: { main: path.resolve(__dirname, 'index.html'), play: path.resolve(__dirname, 'play.html'), g: path.resolve(__dirname, 'g.html'), party: path.resolve(__dirname, 'party.html'), maps: path.resolve(__dirname, 'maps.html'), 'name-it': path.resolve(__dirname, 'name-it.html') },
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-query': ['@tanstack/react-query'],
          'vendor-markdown': ['react-markdown'],
          'vendor-pinyin': ['pinyin-pro'],
          'vendor-dexie': ['dexie', 'dexie-react-hooks'],
          // 🥽 /vr only (lazy): its own chunk, so its hash (and the service worker's download)
          // changes with the library versions, not with every VR code change.
          'vendor-three': ['three', '@react-three/fiber'],
        },
      },
    },
  },
})
