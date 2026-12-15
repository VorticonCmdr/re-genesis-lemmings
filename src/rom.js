import { sequences } from './sequence.js'
import { textPages } from './pages.js'
import { review } from './audit.js'
import { instruments, scanChannels } from './sound.js'
export const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
export const pad = (n, k = 2) => String(n).padStart(k, '0')
export const hex = (n, k = 6) => n.toString(16).toUpperCase().padStart(k, '0')
export const ratings = ['Fun', 'Tricky', 'Taxing', 'Mayhem', 'Present', 'Sunsoft', '2 Player', 'Test']
export const styles = ['Dirt', 'Fire', 'Marble', 'Pillar', 'Crystal', 'Special']
export const skills = ['Climber', 'Floater', 'Bomber', 'Blocker', 'Builder', 'Basher', 'Miner', 'Digger']
const signed = (a, bits) => (a << (32 - bits)) >> (32 - bits)
const rgb = (w) => [0, 4, 8].map((n) => Math.round((((w >> n) & 14) * 255) / 14))

export function normalize(input) {
  let b = new Uint8Array(input)
  if (b.length === 0x100200) b = b.slice(512)
  if (b.length !== 0x100000) throw Error('Expected the 1 MiB Genesis Lemmings cartridge (T-15063).')
  const sega = (b) => String.fromCharCode(...b.subarray(256, 260)) === 'SEGA'
  if (!sega(b)) {
    let swap = b.map((_, i) => b[i ^ 1])
    if (sega(swap)) b = swap
    else b = b.map((_, i) => b[(i & ~16383) + ((i >> 1) & 8191) + (i % 2 ? 0 : 8192)])
  }
  if (!sega(b) || !String.fromCharCode(...b.slice(384, 398)).includes('T-15063'))
    throw Error('Unsupported cartridge. Use Lemmings (NA) for Sega Genesis.')
  // The location tables below are revision-specific. Validate before traversing pointers.
  let crc = -1
  for (const value of b) {
    crc ^= value
    for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  if (~crc >>> 0 !== 0xf015c2ad)
    throw Error('Unsupported or damaged ROM. Expected Lemmings (NA), CRC32 F015C2AD.')
  let sum = 0
  for (let i = 512; i < b.length; i += 2) sum = (sum + 256 * b[i] + b[i + 1]) & 65535
  if (sum !== 0x1de4)
    throw Error('This revision differs from the supported NA cartridge (checksum 1DE4).')
  return b
}
export function archive(input) {
  const b = normalize(input),
    view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const w = (p) => view.getUint16(p),
    long = (p) => view.getUint32(p)
  const str = (p, n) => String.fromCharCode(...b.subarray(p, p + n)).trim()
  const palette = (p, n = 16) => seq(n, (i) => rgb(w(p + 2 * i)))
  const data = {
    Levels: [],
    Sprites: [],
    Objects: [],
    Terrain: [],
    Graphics: [],
    Palettes: [],
    Music: [],
    Sounds: [],
    Instruments: [],
    Envelopes: [],
    Text: [],
    Demos: [],
    ROM: [],
  }
  const add = (category, name, offset, group, details = {}) => {
    const list = data[category],
      index = list.length
    const item = { category, name, offset, group, index, id: category + '-' + index, ...details }
    list.push(item)
    return item
  }
  const pal = (name, p, group = 'Interface', n = 16) =>
    add('Palettes', name, p, group, { colors: palette(p, n) }).colors
  const groundPal = seq(10, (i) =>
    pal(styles[i] && i < 5 ? styles[i] : 'Special ' + (i - 4), 0x6632 + i * 16, 'Landscape', 8),
  )
  const objPal = seq(5, (i) => pal(styles[i] + ' objects', 0x69c4 + i * 32, 'Objects'))
  const walkers = pal('Lemmings', 0x66e2, 'Sprites')
  const paint = (width, height, colors, fn) => {
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      const k = fn(i % width, Math.floor(i / width), i)
      if (!k || !colors[k]) continue
      pixels.set(colors[k], i * 4)
      pixels[i * 4 + 3] = 255
    }
    return { width, height, pixels }
  }
  const terrain = seq(5, (s) => {
    const start = long(0xc6f8 + s * 4),
      stride = w(0xc70c + s * 2),
      base = long(0xc6e4 + s * 4)
    return seq(((s === 4 ? 0x40444 : long(0xc6fc + s * 4)) - start) / 4, (j) => {
      const a = start + 4 * j,
        p = base + w(a),
        width = b[a + 2] * 8,
        height = b[a + 3]
      const grid = new Uint8Array(width * height)
      for (let x = 0; x < width; x++)
        for (let y = 0; y < height; y++) {
          const o = p + (x >> 3) * height + y,
            shift = 7 - (x & 7)
          grid[y * width + x] =
            ((b[o] >> shift) & 1) |
            (((b[o + stride] >> shift) & 1) * 2) |
            (((b[o + 2 * stride] >> shift) & 1) * 4)
        }
      const colors = groundPal[s]
      return add('Terrain', styles[s] + ' ' + pad(j), p, styles[s], {
        width,
        height,
        stride,
        grid,
        colors,
        draw: () => paint(width, height, colors, (_, __, i) => grid[i]),
      })
    })
  })
  const nibble = (bytes, i) => (bytes[i >> 1] >> (i & 1 ? 0 : 4)) & 15
  const tile = (bytes, id, x, y) =>
    nibble(bytes, (id & 2047) * 64 + (id & 4096 ? 7 - y : y) * 8 + (id & 2048 ? 7 - x : x))
  const objNames = [
    [
      'Exit',
      'Hatch',
      'Green flag',
      'Left arrows',
      'Right arrows',
      'Water',
      'Spring',
      'Exit flames',
      'Bear trap',
      'Blue flag',
      'Weight',
      'Marker',
    ],
    [
      'Exit',
      'Hatch',
      'Green flag',
      'Left arrows',
      'Right arrows',
      'Lava',
      'Exit flames',
      'Fire',
      'Fire',
      'Blue flag',
      'Fire',
      'Marker',
    ],
    [
      'Exit',
      'Hatch',
      'Green flag',
      'Left arrows',
      'Right arrows',
      'Slime',
      'Exit flames',
      'Blue flag',
      'Crusher',
      'Hazard',
      'Marker',
    ],
    [
      'Exit',
      'Hatch',
      'Green flag',
      'Left arrows',
      'Right arrows',
      'Water',
      'Exit flames',
      'Blue flag',
      'Rope trap',
      'Spikes right',
      'Spikes left',
      'Marker',
    ],
    [
      'Exit',
      'Hatch',
      'Green flag',
      'Blue flag',
      'Left arrows',
      'Right arrows',
      'Water',
      'Wire trap',
      'Exit flames',
      'Electric trap',
      'Trap',
      'Marker',
    ],
  ]
  const objects = seq(5, (s) => {
    const os = []
    for (let p = long(0xc88a + 4 * s); p < long(0xc79c + 4 * s); p += w(p)) {
      const a = long(p + 2),
        base = long(a + 8),
        stride = w(a + 4),
        frames = b[a + 2],
        colors = objPal[s]
      const width = b[p + 12] * 8,
        height = b[p + 13] * 8
      const parts = seq(w(p + 14) + 1, (i) => {
        const q = p + 16 + 8 * i
        return {
          x: w(q),
          y: w(q + 2),
          id: w(q + 6),
          cols: 1 + ((b[q + 4] >> 2) & 3),
          rows: 1 + (b[q + 4] & 3),
        }
      })
      // Two final marker definitions contain $01F4 / $1770 in place of
      // sane shape and tile words. Use the same strip's other definitions.
      const damaged = parts.some((t) => ((t.id & 2047) + t.cols * t.rows) * 32 > stride)
      if (damaged) {
        if (base === 0xbdf32) parts[2].id = 16
        else if (base !== 0xa6e92) throw Error('Invalid object art')
        else parts.splice(0, parts.length, { x: 0, y: 0, id: 0, cols: 2, rows: 2 })
      }
      const draw = (f = 0) => {
        const pixels = b.subarray(base + (f % frames) * stride, base + ((f % frames) + 1) * stride)
        return paint(width, height, colors, (x, y) => {
          for (const part of parts) {
            const u = x - part.x,
              v = y - part.y
            if (u < 0 || v < 0 || u >= part.cols * 8 || v >= part.rows * 8) continue
            const col = part.id & 2048 ? part.cols - 1 - (u >> 3) : u >> 3
            const row = part.id & 4096 ? part.rows - 1 - (v >> 3) : v >> 3
            return tile(pixels, part.id + col * part.rows + row, u % 8, v % 8)
          }
        })
      }
      const id = os.length
      os.push(
        add('Objects', objNames[s][id] + ' ' + pad(id), base, styles[s], {
          frames,
          width,
          height,
          colors,
          draw,
          definition: p,
          stride,
          damaged,
          initial: b[a + 1],
        }),
      )
    }
    return os
  })
  // Special landscapes use a run length followed by a colour and optional traced edges.
  function special(id) {
    let p = 0x4c964
    for (let i = 1; i < id; i++) p += 2 + w(p)
    let bit = (p + 2) * 8
    const read = (n) => {
      let v = 0
      while (n--) {
        if (bit >= b.length * 8) throw Error('Map stream overflow')
        v = v * 2 + ((b[bit >> 3] >> (7 - (bit % 8))) & 1)
        bit++
      }
      return v
    }
    const grid = new Uint8Array(512 * 160)
    let i = 0,
      color = 0
    while (i < grid.length) {
      let n = 1
      while (read(1)) n++
      const count = 2 ** n + read(n) - 2
      for (let j = 0; j < count && i < grid.length; j++, i++) {
        if (grid[i] & 8) color = grid[i] & 7
        grid[i] = color
      }
      if (i >= grid.length) break
      color = read(3)
      grid[i] = color
      if (read(1)) {
        let x = i % 512,
          y = i >> 9
        while (true) {
          const dir = read(2)
          if (!dir && !read(1)) break
          x += dir ? dir - 2 : read(1) ? 2 : -2
          if (x >= 512) break
          grid[++y * 512 + x] = 8 + color
        }
      }
      i++
    }
    return grid
  }
  const maps = [0x166a8, 0x267ac].map((p, multi) =>
    seq(multi ? 20 : 138, () => {
      const address = p,
        s = b[p++],
        unique = b[p++]
      const records = (fn) => {
        const n = w(p)
        p += 2
        return seq(n, () => {
          p += 4
          return fn(p - 4)
        })
      }
      const parts = records((i) => ({
        x: signed(w(i), 13),
        y: (signed(w(i + 2), 16) >> 7) - 4,
        flags: b[i] >> 5,
        id: b[i + 3] & 63,
      }))
      const steel = records((i) => ({
        x: (w(i) >> 7) * 4,
        y: (w(i) & 127) * 4,
        width: 4 * ((b[i + 2] >> 4) + 1),
        height: 4 * ((b[i + 2] & 15) + 1),
      }))
      const props = records((i) => ({
        x: b[i] * 8,
        y: (b[i + 1] * 4) & 255,
        id: b[i + 2],
        flags: b[i + 3],
      }))
      const colors = groundPal[unique ? 4 + unique : s]
      const pieces = parts.map((part) => ({ ...part, asset: terrain[s][part.id] }))
      const placements = props.map((prop) => ({ ...prop, asset: objects[s][prop.id] }))
      let grid
      function ground() {
        if (grid) return grid
        if (unique) return (grid = special(unique))
        grid = new Uint8Array(512 * 160)
        for (const { x, y, id, flags } of parts) {
          const t = terrain[s][id]
          for (let v = 0; v < t.height; v++) {
            const yy = y + (flags & 2 ? t.height - 1 - v : v)
            if (yy < 0 || yy >= 160) continue
            for (let u = Math.max(0, -x); u < t.width && u + x < 512; u++) {
              const c = t.grid[v * t.width + u],
                k = yy * 512 + x + u
              if (c && (!(flags & 4) || !grid[k])) grid[k] = flags & 1 && !(flags & 4) ? 0 : c
            }
          }
        }
        return grid
      }
      const draw = (frame = 0, layers = {}) => {
        const g = ground()
        const pic = paint(512, 160, colors, (_, __, i) => (layers.terrain === false ? 0 : g[i]))
        if (layers.objects !== false)
          for (const o of props) {
            const t = objects[s][o.id]
            const img = t.draw(o.id === 1 ? 0 : t.initial + frame)
            for (let v = 0; v < t.height && v + o.y < 160; v++)
              for (let u = 0; u < t.width && u + o.x < 512; u++) {
                const k = (o.y + v) * 512 + u + o.x,
                  i = 4 * (v * t.width + u)
                if (
                  !img.pixels[i + 3] ||
                  (o.flags & 128 && g[k] && layers.terrain !== false) ||
                  (o.flags & 64 && !g[k])
                )
                  continue
                pic.pixels.set(img.pixels.subarray(i, i + 4), 4 * k)
              }
          }
        if (layers.steel)
          for (const o of steel)
            for (let y = o.y; y < Math.min(160, o.y + o.height); y++)
              for (let x = o.x; x < Math.min(512, o.x + o.width); x++)
                if ((x + y) % 4 < 2) pic.pixels.set([60, 240, 255, 255], 4 * (512 * y + x))
        return pic
      }
      return {
        address,
        mapEnd: p,
        draw,
        style: styles[unique ? 5 : s],
        colors,
        parts: pieces,
        props: placements,
        steel,
        width: 512,
        height: 160,
        unique,
      }
    }),
  )
  ratings.forEach((rating, r) => {
    const base = r === 7 ? 0x145a0 : r === 6 ? 0x16220 : long(0x51c4 + r * 4),
      music = r === 6 ? 0x16694 : long(0x51dc + (r % 6) * 4)
    seq(r === 7 ? 2 : r === 6 ? 20 : 30, (j) => {
      const p = base + j * 48,
        mapId = w(p + 14)
      add('Levels', str(p + 16, 32), p, rating, {
        ...maps[+(r === 6)][mapId],
        mapId,
        no: j + 1,
        rate: b[p],
        total: b[p + 1],
        save: b[p + 2],
        minutes: b[p + 3],
        tools: b.slice(p + 4, p + 12),
        scroll: w(p + 12),
        song: r === 7 ? 0 : b[music + j],
      })
    })
  })
  // Animation strips in both player colour orders.
  const strips = [
    ['Walking', 0, 8, 10, 9, 2],
    ['Drowning', 0x2d0, 8, 10, 16],
    ['Falling', 0x550, 8, 10, 4, 2],
    ['Exiting', 0x690, 8, 13, 8],
    ['Climbing', 0x830, 8, 11, 8, 2],
    ['Climbing over', 0xaf0, 8, 11, 8, 2],
    ['Oh no!', 0xdb0, 8, 10, 16],
    ['Shrugging', 0x1030, 8, 10, 8, 2],
    ['Splat', 0x12b0, 16, 8, 16],
    ['Blocking', 0x16b0, 16, 10, 16],
    ['Digging', 0x1bb0, 16, 14, 16],
    ['Bashing', 0x22b0, 16, 9, 32, 2],
    ['Mining', 0x34b0, 16, 13, 24, 2],
    ['Building', 0x4830, 16, 13, 16, 2],
    ['Floating', 0x5530, 16, 16, 8, 2],
    ['Burning', 0x5d30, 16, 10, 14],
  ]
  for (let player = 0; player < 2; player++)
    for (const [name, off, width, height, frames, dirs = 1] of strips)
      for (let dir = 0; dir < dirs; dir++) {
        const p = (player ? 0x467d4 : 0x40644) + off + (dir * frames * width * height) / 2
        const draw = (f = 0) =>
          paint(width, height, walkers, (_, __, i) =>
            nibble(b, p * 2 + (f % frames) * width * height + i),
          )
        add(
          'Sprites',
          name + (dirs === 2 ? (dir ? ' left' : ' right') : ''),
          p,
          player ? 'Green team' : 'Blue team',
          { width, height, frames, colors: walkers, draw },
        )
      }
  add('Sprites', 'Explosion particles', 0x80000, 'Effects', {
    width: 256,
    height: 256,
    frames: 53,
    colors: walkers,
    draw: (frame = 0) => {
      const grid = new Uint8Array(256 * 256)
      for (let i = 0; i < 80; i++) {
        const p = 0x80000 + frame * 160 + i * 2
        if (b[p] !== 128) grid[(128 + signed(b[p + 1], 8)) * 256 + 128 + signed(b[p], 8)] = (79 - i) & 15
      }
      return paint(256, 256, walkers, (_, __, i) => grid[i])
    },
  })
  const sheet = (bytes, cols, count, colors) =>
    paint(cols * 8, Math.ceil(count / cols) * 8, colors, (x, y) =>
      tile(bytes, (y >> 3) * cols + (x >> 3), x % 8, y % 8),
    )
  const streams = new Map()
  function unpack(start, count) {
    const bytes = new Uint8Array(count * 32)
    let p = start
    const offsets = []
    for (let i = 0; i < count; i++) {
      offsets.push(p)
      const fill = b[p++],
        mask = long(p)
      p += 4
      for (let k = 0; k < 32; k++) bytes[i * 32 + k] = mask & (0x80000000 >>> k) ? fill : b[p++]
    }
    if (streams.has(start) && streams.get(start).end !== p) throw Error('Conflicting tile count')
    streams.set(start, { start, count, end: p })
    return { bytes, end: p, offsets }
  }
  const mapped = (name, p, cols, rows, n, pa, group = 'Screens', raw = false) => {
    const map = []
    let cursor = p
    while (map.length < cols * rows) {
      let id = w(cursor),
        len = 1
      cursor += 2
      if (!raw && id & 0x4000) {
        len = (id & 127) + 1
        id = w(cursor)
        cursor += 2
      }
      for (let k = 0; k < len; k++) map.push(id)
    }
    if (p === 0x67522) cursor = 0x675d2
    const colors = pa ? pal(name, cursor, 'Screens') : palette(p === 0x30f92 ? 0xcc0 : 0x5aa28)
    if (pa) cursor += 32
    const { bytes, end } = unpack(cursor, n)
    if (map.length !== cols * rows || map.some((id) => (id & 2047) >= n))
      throw Error('Invalid tile map ' + name)
    const width = cols * 8,
      height = rows * 8
    add('Graphics', name, p, group, {
      width,
      height,
      colors,
      end,
      tiles: n,
      tileOffset: cursor,
      pixelAt: (x, y) => tile(bytes, map[(y >> 3) * cols + (x >> 3)], x % 8, y % 8),
      draw: () =>
        paint(width, height, colors, (x, y) =>
          tile(bytes, map[(y >> 3) * cols + (x >> 3)], x % 8, y % 8),
        ),
    })
  }
  mapped('Title logo', 0x2ca8a, 40, 13, 345, true)
  mapped('Title backdrop', 0x30f92, 40, 28, 69, false)
  mapped('Sega logo', 0x67522, 11, 4, 45, true)
  mapped('Sega logo with TM', 0x6757a, 11, 4, 45, true)
  mapped('Opening scene', 0x5a18e, 40, 28, 1057, true)
  mapped('Scene 2', 0x60ab8, 40, 28, 1040, false)
  mapped('Scene 3', 0x36182, 40, 28, 542, false)
  mapped('Snowy mountains', 0x7687a, 40, 11, 297, true)
  mapped('Balloon', 0x75afe, 12, 19, 150, true)
  mapped('Rating cleared', 0x344e4, 20, 19, 151, true)
  mapped('Sunsoft wordmark', 0x35dde, 15, 3, 33, true)
  seq(7, (i) =>
    mapped(
      'Sequence ' + pad(i + 1),
      long(0xfad2 + i * 8),
      40,
      28,
      w(0xfad0 + 8 * i),
      false,
      'Sequence',
      true,
    ),
  )
  function tiles(name, p, n, colors, cols = 16, compressed = true, group = 'Tile sheets') {
    const bytes = compressed ? unpack(p, n).bytes : b.subarray(p, p + 32 * n)
    add('Graphics', name, p, group, {
      width: cols * 8,
      height: 8 * Math.ceil(n / cols),
      colors,
      tiles: n,
      draw: () => sheet(bytes, cols, n, colors),
    })
  }
  const typeface = pal('Lettering', 0xd00),
    hud = pal('Control panel', 0x2b796),
    menu = pal('Menu', 0x32824)
  const intro = pal('Intro characters', 0xfe3c, 'Sprites'),
    ending = pal('Ending characters', 0x70622, 'Sprites')
  for (const [name, p] of [
    ['Stone', 0xcc0],
    ['Shadow', 0xce0],
    ['Blue banners', 0x6702],
    ['Green banners', 0x6722],
    ['Ending', 0x11290],
    ['Ending alternate', 0x112b0],
    ['Foliage', 0x344a4],
    ['Credits', 0x344c4],
    ['Ribbon', 0x353c2],
    ['Menu figures', 0x6f13c],
  ])
    pal(name, p)
  const { bytes: font, offsets: glyphOffsets } = unpack(0x2a7d4, 156)
  const glyph = (id, x, y) => tile(font, id + (y >> 3), x & 7, y & 7)
  add('Graphics', 'Alphabet', 0x2a7d4, 'Tile sheets', {
    width: 208,
    height: 48,
    tiles: 156,
    colors: typeface,
    draw: () => paint(208, 48, typeface, (x, y) => glyph(2 * ((y >> 4) * 26 + (x >> 3)), x, y & 15)),
  })
  tiles('Menu illustrations', 0x2ede8, 264, palette(0x2cd9e), 22)
  tiles('Menu signs', 0x31e26, 135, palette(0x2cd9e), 15)
  tiles('Rating labels', 0x32844, 144, menu, 18)
  tiles('Menu controls', 0x334ba, 156, menu, 12)
  tiles('Two-player panel', 0x2c5b6, 60, hud, 20)
  tiles('Two-player buttons', 0x2c98a, 8, hud, 4, false)
  tiles('Interface symbols', 0x340a4, 31, walkers, 8, false)
  tiles('Ribbons', 0x353e2, 130, palette(0x353c2), 14)
  tiles('Intro details', 0x6ed2c, 52, intro, 13)
  tiles('Balloon figures', 0x6f15c, 282, palette(0x6f13c), 18)
  tiles('Blast mask', 0x40444, 16, walkers, 4, false)
  const mappedTiles = (name, p, cols, rows, bytes, colors) => {
    const width = cols * 8,
      height = rows * 8
    add('Graphics', name, p, 'Interface', {
      width,
      height,
      colors,
      draw: () =>
        paint(width, height, colors, (x, y) =>
          tile(bytes, w(p + 2 * ((y >> 3) * cols + (x >> 3))), x % 8, y % 8),
        ),
    })
  }
  mappedTiles('Skill bar', 0x64be, 30, 3, b.subarray(0x2b7b6), hud)
  const doubleHud = new Uint8Array(92 * 32)
  doubleHud.set(b.subarray(0x2b7b6, 0x2bf36))
  doubleHud.set(b.subarray(0x2c1b6, 0x2c5b6), 60 * 32)
  mappedTiles('Two-player bar', 0x6572, 32, 3, doubleHud, hud)
  const menuTiles = unpack(0x2ede8, 264).bytes
  ;['One player', 'Two players', 'Options 1', 'Options 2'].forEach((name, i) =>
    mappedTiles(name, 0x3052e + 630 * i, 35, 9, menuTiles, palette(0x2cd9e)),
  )
  // Cutscene sprites are made from variable-size hardware sprites with column-major tiles.
  function composite(name, offset, group, frames, colors) {
    const flat = frames.flat(),
      minX = Math.min(...flat.map((t) => t.x)),
      minY = Math.min(...flat.map((t) => t.y))
    const width = Math.max(...flat.map((t) => t.x + t.cols * 8)) - minX,
      height = Math.max(...flat.map((t) => t.y + t.rows * 8)) - minY
    const draw = (f = 0) =>
      paint(width, height, colors, (x, y) => {
        for (const t of frames[f % frames.length]) {
          const u = x + minX - t.x,
            v = y + minY - t.y
          if (u < 0 || v < 0 || u >= t.cols * 8 || v >= t.rows * 8) continue
          const col = t.id & 2048 ? t.cols - 1 - (u >> 3) : u >> 3
          const row = t.id & 4096 ? t.rows - 1 - (v >> 3) : v >> 3
          const c = tile(t.bytes, t.id + col * t.rows + row, u % 8, v % 8)
          if (c) return c
        }
      })
    return add('Sprites', name, offset, group, {
      frames: frames.length,
      width,
      height,
      colors,
      draw,
      initial: name.startsWith('Menu eyes') ? 1 : 0,
    })
  }
  function parts(p, end, bytes, table, base = 0) {
    const frames = []
    while (p < end) {
      const f = []
      for (let j = p + 4; j < p + b[p]; j += 6) {
        const id = table ? w(table + b[j] * 4 + 2) / 32 : w(j + 4) - base
        f.push({
          id,
          bytes,
          x: signed(b[j + 1], 8),
          y: signed(b[j + 2], 8),
          cols: 1 + ((b[j + 3] >> 2) & 3),
          rows: 1 + (b[j + 3] & 3),
        })
      }
      frames.push(f)
      p += b[p]
    }
    return frames
  }
  const menuFrames = (p, bytes) =>
    seq(w(p) + 1, (i) => {
      const q = p + 2 + 8 * i
      return {
        x: signed(w(q), 16),
        y: signed(w(q + 2), 16),
        cols: (b[q + 4] >> 2) + 1,
        rows: (b[q + 4] & 3) + 1,
        id: w(q + 6) & 2047,
        bytes,
      }
    })
  composite(
    'Publisher credits',
    0x32844,
    'Interface',
    [menuFrames(0x1e2c, unpack(0x32844, 144).bytes)],
    menu,
  )
  composite(
    'Start prompt',
    0x2a7d4,
    'Interface',
    [menuFrames(0x1eba, unpack(0x2a7d4, 156).bytes)],
    typeface,
  )
  const faces = unpack(0x31e26, 135).bytes
  for (const i of [0, 2, 3, 4, 5, 7, 8]) {
    const p = 0x147c + 16 * i,
      table = long(p + 12),
      size = b[p + 9]
    const frames = seq(b[p + 5], (j) => [
      {
        id: w(table + 2 * j) - 0x258,
        bytes: faces,
        x: 0,
        y: 0,
        cols: (size >> 2) + 1,
        rows: (size & 3) + 1,
      },
    ])
    composite(
      i ? 'Menu eyes ' + pad(i > 5 ? i - 2 : i - 1) : 'Menu walker',
      0x31e26,
      'Interface',
      frames,
      palette(0x2cd9e),
    )
  }
  const flip = unpack(0x334ba, 156).bytes
  let pos = 0x912
  composite(
    'Rating flip',
    0x334ba,
    'Interface',
    seq(8, () => {
      const p = pos
      pos += b[p]
      return menuFrames(p + 2, flip)
    }),
    menu,
  )
  const ribbons = unpack(0x353e2, 130).bytes
  composite(
    'Celebration',
    0x353e2,
    'Ending',
    [
      seq(15, (i) => {
        const p = 0x35386 + 4 * i
        return {
          x: b[p + 3],
          y: b[p],
          cols: (b[p + 1] >> 2) + 1,
          rows: (b[p + 1] & 3) + 1,
          id: b[p + 2],
          bytes: ribbons,
        }
      }),
    ],
    palette(0x353c2),
  )
  const actions = [
    [0x29130, 0x29198, 0x29294],
    [0x29390, 0x293fc, 0x294cc],
    [0x294cc, 0x2957c, 0x296b4],
    [0x29888, 0x298f8, 0x299c0],
    [0x296b4, 0x29748, 0x29888],
    [0x299c0, 0x299ec, 0x29a3e],
    [0x29a3e, 0x29a6e, 0x29ac6],
    [0x29ac6, 0x29ade, 0x29b06],
    [0x29b06, 0x29b36, 0x29b8e],
    [0x29b8e, 0x29bba, 0x29d7a],
  ]
  const poses = []
  actions.forEach(([table, p, end], i) => {
    const offset = long(0xfdec + 4 * i),
      n = w(0xfd76 + 2 * i)
    poses.push(parts(p, end, unpack(offset, n).bytes, table))
    composite('Intro ' + pad(i + 1), offset, 'Intro', poses[i], intro)
  })
  composite('Finale', 0x70642, 'Ending', parts(0x28d00, 0x290ca, unpack(0x70642, 685).bytes), ending)
  for (let i = 0; i < 5; i++) {
    const p = long(0xe90a + i * 4)
    composite(
      'Finale ' + pad(i + 1),
      p,
      'Ending',
      parts(0x290ca, 0x29130, unpack(p, 172).bytes, 0, 685),
      ending,
    )
  }
  const balloon = unpack(0x6f15c, 282).bytes
  let cursor = 0xed40
  const flight = seq(36, () => {
    const p = cursor
    cursor += 4 + (b[p] + 1) * 4
    return seq(b[p] + 1, (i) => {
      const a = p + 4 + 4 * i
      return {
        id: w(0xece4 + b[a + 3] * 2),
        bytes: balloon,
        x: signed(b[a], 8) + signed(b[p + 1], 8),
        y: signed(b[a + 1], 8) + signed(b[p + 2], 8),
        cols: (b[a + 2] >> 2) + 1,
        rows: (b[a + 2] & 3) + 1,
      }
    })
  })
  composite('Balloon flight', 0x6f15c, 'Intro', flight, palette(0x6f13c))
  add('Sprites', 'Countdown', 0x9e40, 'Interface', {
    frames: 5,
    width: 8,
    height: 5,
    colors: walkers,
    draw: (f = 0) => paint(8, 5, walkers, (_, __, i) => nibble(b, 0x9e40 * 2 + 40 * (f % 5) + i)),
  })
  function sound(bank, code, music = 0) {
    const base = 0xe0000 + bank * 32768,
      offset = base + (view.getUint16(base + 2 + code * 2, true) & 32767)
    const links = music ? data.Levels.filter((l) => l.song === music) : []
    const title = music
      ? 'Track ' + pad(music)
      : bank >= 2
        ? 'Sample ' + pad(bank === 2 ? code : code + 14)
        : 'Effect ' + pad(code - 15, 3)
    const uses = { 6: 'Burning', 12: 'Exit', 14: 'Drowning', 15: 'Splat' }
    const effect =
      bank === 2 ? code : bank === 3 ? [15, 16, 17, 18, 19, 21, 22, 20, 23][code - 1] : code - 15
    add(
      music ? 'Music' : 'Sounds',
      title + (!music && uses[effect] ? ' · ' + uses[effect] : ''),
      offset,
      'Bank ' + bank,
      {
        bank,
        code,
        links,
        ...(bank >= 2 ? { sample: offset + 15, size: view.getUint16(offset + 12, true) } : {}),
      },
    )
  }
  for (let i = 1; i <= 25; i++) sound(b[0x1276a + i * 2], b[0x1276b + i * 2], i)
  for (let g of [2, 3, 0, 1]) for (let i = g >= 2 ? 1 : 16; i <= [142, 142, 14, 9][g]; i++) sound(g, i)
  for (const [start, end, group] of [
    [0x100, 0x190, 'Header'],
    [0xd50, 0x137a, 'Welcome'],
    [0x1680, 0x16b5, 'Sound test'],
    [0x5458, 0x5488, 'Ratings'],
    [0x5584, 0x570b, 'Briefing'],
    [0x5958, 0x59d8, 'Multiplayer'],
    [0x5b30, 0x5e88, 'Results'],
    [0xdb94, 0xdce6, 'Passwords'],
    [0xe9f8, 0xea1c, 'Prompts'],
    [0x10b74, 0x10bc8, 'Results'],
    [0x112f0, 0x12448, 'Credits'],
  ]) {
    for (let i = start; i < end; ) {
      const p = i
      while (i < end && b[i] >= 32 && b[i] < 127) i++
      const text = str(p, i - p)
      if (text.length >= 2 && /[a-zA-Z]/.test(text)) add('Text', text, p, group, { length: i - p })
      i++
    }
  }
  for (const level of data.Levels)
    add('Text', level.name, level.offset + 16, 'Level names', { length: 32, level })
  tiles('HUD numbers', 0x6ffc, 12, hud, 6)

  const maskPal = [[0, 0, 0], walkers[15]]
  for (const [name, off, width, height, frames, dirs = 1] of strips) {
    const count = frames * dirs,
      offset = 0x78422 + off
    add('Sprites', name + ' mask', offset, 'Masks', {
      width,
      height,
      frames: count,
      colors: maskPal,
      draw: (f = 0) =>
        paint(width, height, maskPal, (_, __, i) =>
          nibble(b, offset * 2 + (f % count) * width * height + i) ? 1 : 0,
        ),
    })
  }
  for (let i = 0; i < 8; i++) {
    const p = long(0x1f3c + 4 * i),
      second = long(0x1f5c + 4 * i)
    const level = data.Levels.find((l) => l.offset === long(0x5152 + i * 4) + 48 * w(0x5192 + i * 2))
    const stream = b.slice(p, second),
      stop = stream.indexOf(238)
    const samples = stream.slice(0, stop < 0 ? stream.length : stop)
    add('Demos', level.name, p, 'Demo ' + pad(i + 1), {
      level,
      samples,
      second,
      secondary: b.slice(second, second + 608),
    })
  }
  const regions = [
    [0, 'Vectors'],
    [256, 'Cartridge header'],
    [512, 'Program and text'],
    [0x12b9c, 'Z80 driver'],
    [0x14000, 'Level records'],
    [0x165e0, 'Music assignments'],
    [0x166a8, 'Solo maps'],
    [0x267ac, 'Two-player maps'],
    [0x28d00, 'Sprite mappings'],
    [0x29d7a, 'Object definitions'],
    [0x2a7d4, 'Interface and graphics'],
    [0x38e1e, 'Controller demos'],
    [0x40000, 'Terrain index'],
    [0x40444, 'Lemmings'],
    [0x4c964, 'Special maps'],
    [0x5a18e, 'Intro graphics'],
    [0x78422, 'Sprite masks'],
    [0x80000, 'Particles'],
    [0x82120, 'Landscape planes'],
    [0x9e8d2, 'Object art'],
    [0xc0000, 'Title sequence'],
    [0xe0000, 'Music bank 0'],
    [0xe8000, 'Music bank 1'],
    [0xf0000, 'PCM bank 2'],
    [0xf8000, 'PCM bank 3'],
  ]
  regions.forEach(([offset, name], i) =>
    add('ROM', name, offset, 'Cartridge', { end: regions[i + 1]?.[0] ?? b.length }),
  )
  // Additional entries come last so existing bookmarks remain valid.
  pal('Landscape extension', 0x66d2, 'Landscape', 8)
  const stone = pal('Text backdrop', 0x6742)
  pal('Ending fade', 0x112d0)
  pal('Sega color cycle', 0xe506, 'Screens', 31)
  tiles('Control panel tiles', 0x2b7b6, 112, hud, 16, false)
  tiles('Map tile · second copy', 0x34484, 1, walkers, 1, false, 'Interface')
  tiles('Two-player map tile', 0x6a64, 1, walkers, 1, false, 'Interface')
  data.Graphics.at(-2).copyOf = data.Graphics.at(-1)
  // VDP sprite attributes at $6386 and the single-player setup at $5FF8.
  const markers = b.subarray(0x340a4, 0x34484)
  composite(
    'Selection cursor',
    0x340a4,
    'Interface',
    seq(2, (i) => [{ bytes: markers, id: i * 4, cols: 2, rows: 2, x: 0, y: 0 }]),
    walkers,
  )
  for (const [name, id] of [
    ['Skill selector', 8],
    ['Second selector', 14],
  ]) {
    composite(
      name,
      0x340a4 + id * 32,
      'Interface',
      [[{ bytes: markers, id, cols: 2, rows: 3, x: 0, y: 0 }]],
      walkers,
    )
  }
  const divider = unpack(0x2c5b6, 60).bytes
  composite(
    'Split-screen divider',
    0x2c5b6,
    'Interface',
    [
      seq(5, (i) => {
        const p = 0x63f6 + 8 * i
        return { bytes: divider, id: (w(p + 4) & 2047) - 0x4b1, cols: 3, rows: 4, x: w(p + 6), y: w(p) }
      }),
    ],
    hud,
  ).definition = 0x63f6
  for (let i = 0; i < 2; i++)
    mappedTiles('Menu inset ' + (i + 1), long(0x794 + 4 * i), 7, 5, menuTiles, palette(0x2cd9e))
  const flag = composite(
    'Green flag · earlier copy',
    0x9fd12,
    'Extra art',
    seq(7, (i) => [{ bytes: b.subarray(0x9fd12, 0xa0092), id: 4 * i, cols: 2, rows: 2, x: 0, y: 0 }]),
    objPal[0],
  )
  flag.copyOf = data.Objects.find((a) => a.offset === 0xa0092)
  const mirror = composite(
    'Menu walker · mirrored',
    0x31e26,
    'Interface',
    seq(b[0x1491], (i) => [
      { bytes: faces, id: 2048 | (w(long(0x1498) + 2 * i) - 0x258), cols: 3, rows: 2, x: 0, y: 0 },
    ]),
    palette(0x2cd9e),
  )
  mirror.definition = 0x148c
  // The secondary intro table uses absolute tile indices.
  const alt = parts(0x29294, 0x29390, unpack(long(0xfdec), w(0xfd76)).bytes)
  const alternate = composite('Intro 01 · alternate mapping', long(0xfdec), 'Intro', alt, intro)
  alternate.definition = 0x29294
  // Preserve all 30 tiles in each fire frame including the cropped edge.
  composite(
    'Fire · complete strip',
    0xabad2,
    'Extra art',
    seq(10, (i) => [{ bytes: b.subarray(0xabad2, 0xae052), id: 30 * i, cols: 10, rows: 3, x: 0, y: 0 }]),
    objPal[1],
  )
  // Display the actual terminal glyphs with their two lookup keys.
  add('Graphics', 'Password arrows', glyphOffsets[152], 'Interface', {
    colors: typeface,
    width: 16,
    height: 16,
    tiles: 4,
    draw: () => paint(16, 16, typeface, (x, y) => glyph(b[0x724a + 28 + (x >> 3)], x, y)),
  })
  // Both walker tables have a sixteenth, out-of-cycle tile number.
  for (let i = 0; i < 2; i++) {
    const p = 0xa9e + 32 * i + 30
    const still = composite(
      'Menu walker · extra pose ' + (i + 1),
      0x31e26,
      'Extra art',
      [[{ bytes: faces, id: (i * 2048) | (w(p) - 0x258), cols: 3, rows: 2, x: 0, y: 0 }]],
      palette(0x2cd9e),
    )
    still.definition = p
  }
  add('Text', str(0xdb4e, 21), 0xdb4e, 'Passwords', { length: 21 })
  for (let i = 0; i < 6; i++)
    add('Text', str(0x5458 + i * 8, 8), 0x5458 + i * 8, 'Ratings', { length: 8 })
  textPages(b, add, data, paint, glyph, stone, palette)
  // Several assets are inlined between code routines, outside the graphics banks.
  const codes = b.subarray(0x724a, 0x72ca)
  for (let p = 0x24b7; p < 0x2504; p += 7) {
    const name = Array.from(b.subarray(p, p + 7), (v) =>
      v ? String.fromCharCode(codes.indexOf(v)) : ' ',
    )
      .join('')
      .trim()
    add('Text', name, p, 'HUD labels', { length: 7, encoded: true })
  }
  add('Sprites', 'HUD status labels', 0x24b0, 'Interface', {
    frames: 11,
    width: 56,
    height: 16,
    colors: walkers,
    length: 84,
    draw: (f = 0) =>
      paint(56, 16, walkers, (x, y) => {
        const id = b[0x24b7 + 7 * (f % 11) + (x >> 3)]
        const c = id ? glyph(id, x, y) : 0
        return c ? c + 7 : 15
      }),
  })
  tiles('HUD border', 0x2d92, 2, walkers, 1, false, 'Interface')
  for (const [name, offset, height, frames = 1] of [
    ['Explosion cutout', 0x8e5a, 22],
    ['Basher right', 0x8f56, 10, 4],
    ['Basher left', 0x8fa6, 10, 4],
    ['Miner right', 0x8ff6, 13, 2],
    ['Miner left', 0x902a, 13, 2],
    ['Bridge brick', 0x905e, 1],
    ['Digger cutout', 0x9060, 2],
  ])
    add('Sprites', name, offset, 'Terrain masks', {
      width: 16,
      height,
      frames,
      length: 2 * height * frames,
      colors: maskPal,
      draw: (f = 0) =>
        paint(
          16,
          height,
          maskPal,
          (x, y) => (w(offset + 2 * (y + height * (f % frames))) >> (15 - x)) & 1,
        ),
    })
  const floater = data.Sprites.find((a) => a.name === 'Floating right')
  const fall = seq(104, (i) => ({ frame: b[0x8e86 + 2 * i], dy: signed(b[0x8e87 + 2 * i], 8) }))
  add('Sprites', 'Floater descent', 0x8e86, 'Movement', {
    width: 16,
    height: 16,
    frames: fall.length,
    steps: fall,
    length: 208,
    colors: walkers,
    draw: (f = 0) => floater.draw(fall[f % fall.length].frame),
  })
  // Pose numbers are local to the art selected by the second dispatch
  // ($10626). Preserve the signed per-step deltas separately from delays.

  for (const [name, offset, n, choose, delay, extra] of [
    ['Intro · turn and wait', 0x10302, 20, (i) => (i < 4 ? 9 : 10), 20],
    ['Intro · reverse pose', 0x104c2, 7, () => 7, 8],
    ['Intro · held pose', 0x1092a, 10, (i) => (i === 7 ? 8 : 2), 10],
    [
      'Intro · leap',
      0x1039a,
      8,
      () => 4,
      0,
      (i) => ({ vx: signed(w(0x103a2 + i * 2), 16) / 256, vy: signed(w(0x103b2 + i * 2), 16) / 256 }),
    ],
    [
      'Intro · short leap',
      0x103c2,
      6,
      () => 4,
      0,
      (i) => ({ vy: signed(w(0x103c8 + i * 2), 16) / 256 }),
    ],
    ['Intro · ascent', 0x10546, 12, () => 3, 0, (i) => ({ dy: signed(b[0x10552 + i], 8) })],
  ]) {
    const steps = seq(n, (i) => ({
      frame: delay ? b[offset + i] : i,
      strip: choose(i),
      delay: b[offset + delay + i],
      ...extra?.(i),
    }))
    const item = composite(
      name,
      offset,
      'Movement',
      steps.map(({ frame, strip }) => poses[strip - 1][frame]),
      intro,
    )
    item.steps = steps
    item.stepStride = 1
  }
  for (const [name, offset] of [
    ['Climbing over right', 0x7e30],
    ['Climbing over left', 0x7e38],
    ['Drowning', 0x7838],
  ]) {
    const strip = data.Sprites.find((a) => a.name === name)
    const steps = seq(strip.frames, (i) => ({ frame: i, x: signed(b[offset + i], 8) }))
    add('Sprites', name + ' · offsets', offset, 'Movement', {
      width: 16,
      height: strip.height,
      frames: steps.length,
      steps,
      stepStride: 1,
      colors: walkers,
      draw: (f = 0) => {
        const { frame, x } = steps[f % steps.length]
        const src = strip.draw(frame),
          pixels = new Uint8ClampedArray(16 * strip.height * 4)
        for (let y = 0; y < strip.height; y++)
          pixels.set(src.pixels.subarray(y * 32, y * 32 + 32), 4 * (16 * y + 8 + x))
        return { width: 16, height: strip.height, pixels }
      },
    })
  }
  let bx = 0,
    by = 0
  const motion = seq(42, (i) => {
    const p = 0xeaec + i * 6
    const step = {
      frame: b[p],
      ticks: b[p + 1],
      dx: signed(w(p + 2), 16) / 256,
      dy: signed(w(p + 4), 16) / 256,
    }
    const x = Math.floor(bx),
      y = Math.floor(by)
    bx += step.dx * step.ticks
    by += step.dy * step.ticks
    return { ...step, x, y }
  })
  const takeoff = composite(
    'Balloon choreography',
    0x6f15c,
    'Intro',
    motion.map(({ frame, x, y }) => flight[frame].map((t) => ({ ...t, x: x + t.x, y: y + t.y }))),
    palette(0x6f13c),
  )
  takeoff.steps = motion
  takeoff.definition = 0xeaec
  const details = unpack(0x6ed2c, 52).bytes
  const overlay = composite(
    'Title overlay',
    0x6ed2c,
    'Intro',
    seq(7, (i) => {
      const p = 0xfa5e + 16 * i
      return seq(b[p + 3] ? 2 : 1, (j) => {
        const q = p + 8 * j
        return {
          bytes: details,
          id: (w(q + 4) & 2047) - 0x6a4,
          x: w(q + 6) - 128,
          y: w(q) - 128,
          cols: 1 + (b[q + 2] >> 2),
          rows: 1 + (b[q + 2] & 3),
        }
      })
    }),
    intro,
  )
  overlay.definition = 0xfa5e
  const scenes = data.Graphics.filter((a) => a.group === 'Sequence')
  add('Graphics', 'Title zoom', 0xface, 'Sequence', {
    width: 320,
    height: 224,
    frames: 7,
    definition: 0xfa5e,
    colors: scenes[0].colors.concat(intro),
    draw: (f = 0) => {
      const pic = scenes[f % 7].draw(),
        sprite = overlay.draw(f)
      for (let y = 0; y < sprite.height; y++)
        for (let x = 0; x < sprite.width; x++) {
          const i = (y * sprite.width + x) * 4
          if (sprite.pixels[i + 3])
            pic.pixels.set(sprite.pixels.subarray(i, i + 4), ((y + 69) * 320 + x + 31) * 4)
        }
      return pic
    },
  })
  instruments(b, add)
  const headers = scanChannels(b, add)
  for (const a of data.Music) {
    const base = 0xe0000 + a.bank * 32768
    a.codes = seq(15, (i) => i + 1).filter(
      (code) => base + (view.getUint16(base + 2 + 2 * code, true) & 32767) === a.offset,
    )
  }
  for (const a of [...data.Instruments, ...data.Music, ...data.Sounds]) {
    const header = headers.find((h) => h.start === a.offset)
    if (header) a.channels = header.channels
  }
  const programs = sequences(b, headers, data, add)
  const audit = review(b, data, streams, headers, programs)
  const all = Object.values(data).flat()
  return { data, b, all, paint, sheet, palette, unpack, audit }
}
