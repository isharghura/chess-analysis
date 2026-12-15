// Copies the Stockfish.js engine builds that we self-host into public/engines.
// The full (~94 MB) wasm is too large to self-host on most static hosts; only its
// small loader script is copied, and the wasm is streamed from unpkg at runtime.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules/stockfish/bin')
const out = join(root, 'public/engines')
mkdirSync(out, { recursive: true })

const files = [
  'stockfish-19-lite.js',
  'stockfish-19-lite.wasm',
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
  'stockfish-19.js',
  'stockfish-19-single.js',
]
for (const f of files) {
  if (!existsSync(join(src, f))) throw new Error(`missing engine file ${f} — run npm install`)
  copyFileSync(join(src, f), join(out, f))
}
console.log(`copied ${files.length} engine files to public/engines`)
