import { build, normalizePath } from 'vite'
import { resolve } from 'node:path'
import { readFile, readdir, writeFile } from 'node:fs/promises'

// Never expand the LAN-only glob. Hiding the fetch after glob expansion
// still causes Vite to emit the cartridge in the build output.
const outDir = 'dist/pages'
const local = normalizePath(resolve('src/cartridges.js'))
await build({
  base: '/re-genesis-lemmings/',
  publicDir: false,
  build: { outDir, emptyOutDir: true },
  plugins: [
    {
      name: 'file-picker-only',
      enforce: 'pre',
      load(id) {
        if (id === local) return 'export default {}'
      },
    },
  ],
})

const read = (path) => readFile(path, 'utf8')
const z80 = await read('audio/z80.h')
const notices = [
  'Lemmings Asset Explorer',
  'Source and audio rebuild instructions at https://github.com/VorticonCmdr/re-genesis-lemmings',
  await read('LICENSE'),
  'Nuked OPN2 · Copyright (C) 2017-2022 Alexey Khokholov (Nuke.YKT) · LGPL-2.1-or-later',
  await read('audio/LICENSE'),
  'chips Z80',
  z80.slice(z80.indexOf('zlib/libpng license'), z80.indexOf('*/', z80.indexOf('zlib/libpng license'))),
  'Lucide',
  await read('node_modules/lucide/LICENSE'),
  'Inter',
  await read('node_modules/@fontsource-variable/inter/LICENSE'),
  'IBM Plex Mono',
  await read('node_modules/@fontsource/ibm-plex-mono/LICENSE'),
]
await writeFile(outDir + '/licenses.txt', notices.join('\n\n'))

// Fail closed if a new asset type or a cartridge-sized bundle appears.
for (const file of await readdir(outDir, { recursive: true, withFileTypes: true })) {
  if (file.isDirectory()) continue
  const path = resolve(file.parentPath, file.name)
  if (
    !file.isFile() ||
    !/^(index\.html|licenses\.txt|.+\.(css|js|woff2?|wasm))$/.test(file.name) ||
    (await readFile(path)).length >= 0x100000
  )
    throw Error('Unexpected public file ' + path)
}
