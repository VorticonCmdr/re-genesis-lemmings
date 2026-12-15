// Fields of the records embedded between 68000 routines.
const hex = (v) => '$' + v.toString(16).toUpperCase()
const pointers = [
  0x68e, 0x794, 0x5152, 0x5172, 0x51c4, 0x51dc, 0xc6e4, 0xc6f8, 0xc79c, 0xc88a, 0xe90a, 0xfdec, 0xfe14,
]
// The bootstrap is copied to Z80 address zero at reset. It clears RAM,
// initializes registers and finishes with a JP (HL) idle loop.
const reset = {
  0xaf: 'XOR A',
  0xf9: 'LD SP,HL',
  0x77: 'LD (HL),A',
  0xedb0: 'LDIR',
  0xdde1: 'POP IX',
  0xfde1: 'POP IY',
  0xed47: 'LD I,A',
  0xed4f: 'LD R,A',
  0xd1: 'POP DE',
  0xe1: 'POP HL',
  0xf1: 'POP AF',
  8: "EX AF,AF'",
  0xd9: 'EXX',
  0xc1: 'POP BC',
  0xf3: 'DI',
  0xed56: 'IM 1',
  0xe9: 'JP (HL)',
}
export function tables(b, code, add) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const word = (p) => v.getUint16(p)
  for (const t of code.tables) {
    const { start, end, label } = t
    const targets = code.indirect.get(start - 4)
    for (let p = start; p < end; ) {
      const j = p - start
      const put = (n, text, refs = [], name = label) => {
        if (p + n > end) throw Error('Table overrun ' + label)
        add({ start: p, end: p + n }, name, text, refs)
        p += n
      }
      if (start === 0x2c4) {
        const op = b[p]
        if ([1, 17, 33].includes(op))
          put(
            3,
            'LD ' + { 1: 'BC', 17: 'DE', 33: 'HL' }[op] + ',' + hex(v.getUint16(p + 1, true)),
            [],
            'Z80',
          )
        else if (op === 54) put(2, 'LD (HL),' + hex(b[p + 1]), [], 'Z80')
        else if (reset[op]) put(1, reset[op], [], 'Z80')
        else if (reset[word(p)]) put(2, reset[word(p)], [], 'Z80')
        else throw Error('Unknown bootstrap instruction')
      } else if (targets && label.endsWith(' dispatch')) {
        const q = targets[j / 2]
        put(2, 'slot ' + j / 2 + ' → ' + hex(q), [q])
      } else if (pointers.includes(start)) {
        const q = v.getUint32(p)
        put(4, '[' + j / 4 + '] ' + hex(q), [q])
      } else if (start === 0x28e) {
        if (j < 6) put(2, 'D' + (5 + j / 2) + ' = ' + hex(word(p)))
        else put(4, 'A' + (j - 6) / 4 + ' = ' + hex(v.getUint32(p)))
      } else if (start === 0x2a8) {
        if (j < 24) put(1, 'R' + j + ' = ' + hex(b[p]))
        else put(4, hex(v.getUint32(p)), [], 'VDP clear command')
      } else if (start === 0x6ae0 || start === 0x3b78) put(2, 'R' + (b[p] & 31) + ' = ' + hex(b[p + 1]))
      else if (start === 0x24b0) {
        const glyphs = b.subarray(0x724a, 0x72ca)
        put(
          7,
          Array.from(b.subarray(p, p + 7), (c) => (c ? String.fromCharCode(glyphs.indexOf(c)) : ' '))
            .join('')
            .trim() || 'Clear',
        )
      } else if (start === 0x249c) put(1, 'State ' + j, [0x24b0 + b[p]])
      else if (start === 0x912) put(b[p], 'Delay ' + b[p + 1] + ' · ' + (word(p + 2) + 1) + ' sprites')
      else if (start === 0x8e86) put(2, 'Pose ' + b[p] + ' · Δy ' + v.getInt8(p + 1))
      else if (start === 0xeaec)
        put(
          6,
          'Pose ' +
            b[p] +
            ' · ' +
            b[p + 1] +
            ' ticks · velocity ' +
            v.getInt16(p + 2) / 256 +
            ', ' +
            v.getInt16(p + 4) / 256,
        )
      else if (start === 0xfa5e)
        put(
          8,
          word(p)
            ? 'Tile ' +
                hex(word(p + 4) & 2047) +
                ' · x ' +
                (word(p + 6) - 128) +
                ' · y ' +
                (word(p) - 128)
            : 'Empty',
        )
      else if (start === 0xface) {
        const q = v.getUint32(p + 4)
        put(8, 'Buffer ' + word(p) + ' · ' + word(p + 2) + ' tiles', [q])
      } else if (start === 0x9210 || start === 0xa098) put(2, 'Frame ' + j / 2 + ' · offset ' + word(p))
      else if (start === 0x7838 || start === 0x7e30) put(1, 'x ' + v.getInt8(p))
      else if ([0x5192, 0x908, 0xc70c, 0x2a90, 0xfd76, 0x12b9a].includes(start))
        put(2, '[' + j / 2 + '] ' + word(p))
      else if (start >= 0x8e5a && start < 0x9064)
        put(2, word(p).toString(2).padStart(16, '0').replaceAll('0', '·').replaceAll('1', '█'))
      else {
        const n = Math.min(8, end - p)
        put(n, [...b.subarray(p, p + n)].map(hex).join(' '))
      }
    }
  }
}
