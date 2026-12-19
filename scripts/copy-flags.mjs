// Copies the 3:2 flag SVGs into public/flags, so a player's flag loads from our own origin
// (cross-origin images need CORP headers under our COEP) and only when it's shown.
import { cpSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
cpSync(join(root, 'node_modules/country-flag-icons/3x2'), join(root, 'public/flags'), { recursive: true })
console.log('copied flags to public/flags')
