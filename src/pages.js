// The text engine ($71E2) takes x, y, style and a NUL-terminated string.
// Dynamic substitutions below $1C are left blank in this static view.
export const pageRanges = [
  [0x1680, 0x16b6, 'Sound test'],
  [0x5584, 0x570a, 'Briefing'],
  [0x5958, 0x5aa8, 'Multiplayer'],
  [0x5aa8, 0x5e82, 'Results'],
  [0xdb94, 0xdce4, 'Passwords'],
  [0xe9f8, 0xea1c, 'Prompts'],
  [0x10b74, 0x10bcc, 'Rating'],
  [0x112f0, 0x12448, 'Credits'],
]
export function textPages(b, add, data, paint, glyph, stone, palette) {
  const backdrop = data.Graphics.find((a) => a.offset === 0x30f92)
  const background = Uint8Array.from({ length: 320 * 224 }, (_, i) =>
    backdrop.pixelAt(i % 320, Math.floor(i / 320)),
  )
  const lines = new Map(data.Text.map((a) => [a.offset, a]))
  for (const [start, end, group] of pageRanges) {
    const credits = group === 'Credits'
    const colors = [...stone, ...palette(credits ? 0x11290 : 0x6702, 32)]
    let number = 0
    for (let p = start; p < end; ) {
      if (b[p] >= 254) {
        p++
        continue
      }
      const offset = p
      const runs = []
      while (p < end && b[p] < 254) {
        const x = b[p++],
          y = b[p++],
          style = b[p++],
          pos = p
        while (p < end && b[p]) p++
        if (p >= end || x >= 40 || y >= 28 || style > 5) throw Error('Unexpected text command')
        const bytes = b.subarray(pos, p++)
        const text = String.fromCharCode(...bytes)
          .replace(/[\x01-\x1f]/g, ' ')
          .trim()
        runs.push({ x, y, style, bytes, text })
        for (let i = 0; i < bytes.length; ) {
          let j = i
          while (j < bytes.length && bytes[j] >= 32 && bytes[j] < 127) j++
          const part = String.fromCharCode(...bytes.subarray(i, j)).trim()
          if (part && (!lines.has(pos + i) || lines.get(pos + i).length < j - i))
            add('Text', part, pos + i, group, { length: j - i })
          i = j + 1
        }
      }
      number++
      const name = runs.map((r) => r.text).find(Boolean)
      const title =
        group === 'Sound test'
          ? 'Sound test mode'
          : group + ' ' + String(number).padStart(2, '0') + ' · ' + (name || 'Clear line')
      add('Graphics', title, offset, credits ? 'Credits' : 'Text screens', {
        width: 320,
        height: 224,
        colors,
        length: p - offset,
        template: true,
        draw: (_, controls = {}) => {
          const pixels = background.slice()
          for (const { x, y, style, bytes } of runs) {
            bytes.forEach((value, i) => {
              // $1608 writes two adjacent glyphs per byte at $C530 and $C630.
              if (offset === 0x1680 && (y === 10 || y === 12) && x + i >= 24 && x + i <= 25) {
                const number = (y === 10 ? controls.bank : controls.code) ?? 0
                value = number
                  .toString(16)
                  .toUpperCase()
                  .padStart(2, '0')
                  .charCodeAt(x + i - 24)
              }
              if (value < 28 || x + i >= 40) return
              for (let v = 0; v < 16; v++)
                for (let u = 0; u < 8; u++) {
                  const c = glyph(b[0x724a + value], u, v)
                  if (c)
                    pixels[(y * 8 + v) * 320 + (x + i) * 8 + u] =
                      16 + 16 * Math.floor(style / 3) + 4 * (style % 3) + c
                }
            })
          }
          return paint(320, 224, colors, (_, __, i) => pixels[i])
        },
      })
    }
  }
}
