import { defineConfig } from 'vite'

export default defineConfig({
  // Keep Rapier's exact locked WASM payload separate from JS. The compat
  // build embeds 1.9 MB of base64. Use a same-origin binary in production
  // so V8 needn't parse/decode it. Development and node use stock init().
  plugins: [
    {
      name: 'separate-rapier-binary',
      apply: 'build',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/@dimforge/rapier3d-compat/rapier.es.js')) return
        const inline = /[\w$]+\.toByteArray\("(AGFzbQE[A-Za-z0-9+/=]+)"\)\.buffer/
        const found = code.match(inline)
        if (!found) throw Error('Check the Rapier module format before updating it.')
        const source = Buffer.from(found[1], 'base64')
        const ref = this.emitFile({ type: 'asset', name: 'rapier.bin', source })
        return {
          code: code.replace(
            inline,
            '(yield (yield fetch(import.meta.ROLLUP_FILE_URL_' + ref + ')).arrayBuffer())',
          ),
          map: null,
        }
      },
    },
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three'
          if (id.includes('/node_modules/@dimforge/')) return 'rapier'
        },
      },
    },
  },
})
