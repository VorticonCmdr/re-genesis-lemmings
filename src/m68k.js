import { paths, resolveInterrupts, outsideNotes, checkEntries } from './paths.js'
// The subset of MC68000 encodings in T-15063. Read directly from ROM.
// All addresses below are physical offsets. A PC-relative effective address
// uses the extension word's address, not the next instruction's address.
const hex = (n) => '$' + n.toString(16).toUpperCase()
const signed = (n, bits) => (n << (32 - bits)) >> (32 - bits)
const cc = 'T F HI LS CC CS NE EQ VC VS PL MI GE LT GT LE'.split(' ')
const sizes = ['B', 'W', 'L']
export function instruction(view, start) {
  let p = start,
    target,
    flow
  const w = () => {
    const v = view.getUint16(p)
    p += 2
    return v
  }
  const l = () => w() * 65536 + w()
  const op = w(),
    group = op >>> 12,
    mode = (op >> 3) & 7,
    r = op & 7,
    d = (op >> 9) & 7,
    condition = (op >> 8) & 15
  const sz = sizes[(op >> 6) & 3],
    dr = 'D' + d
  const index = (v) => (v & 32768 ? 'A' : 'D') + ((v >> 12) & 7) + (v & 2048 ? '.L' : '.W')
  const immediate = (size) => '#' + hex(size === 'L' ? l() : w() & (size === 'B' ? 255 : 65535))
  function ea(size = sz, m = mode, n = r) {
    const reg = 'A' + n
    if (m === 0) return 'D' + n
    if (m === 1) return reg
    if (m === 2) return '(' + reg + ')'
    if (m === 3) return '(' + reg + ')+'
    if (m === 4) return '-(' + reg + ')'
    if (m === 5) return signed(w(), 16) + '(' + reg + ')'
    if (m === 6) {
      const v = w()
      return signed(v, 8) + '(' + reg + ',' + index(v) + ')'
    }
    if (n === 4) return immediate(size)
    if (n < 2) {
      target = n ? l() : w()
      return hex(target) + (n ? '.L' : '.W')
    }
    const base = p,
      v = w()
    target = base + signed(v, n === 2 ? 16 : 8)
    return hex(target) + '(PC' + (n === 2 ? '' : ',' + index(v)) + ')'
  }
  function out(name, size, ...args) {
    if (!name || !Number.isInteger(p) || p <= start) throw Error('Unsupported opcode at ' + hex(start))
    return { start, end: p, name: name + (size ? '.' + size : ''), args: args.join(', '), target, flow }
  }
  if (group === 0) {
    if (op & 256 || (op & 0xf00) === 0x800) {
      const bit = op & 256 ? dr : '#' + w()
      return out(['BTST', 'BCHG', 'BCLR', 'BSET'][(op >> 6) & 3], mode ? 'B' : 'L', bit, ea())
    }
    return out(['ORI', 'ANDI', 'SUBI', 'ADDI', null, 'EORI', 'CMPI'][d], sz, immediate(sz), ea())
  }
  if (group <= 3) {
    const size = ['', 'B', 'L', 'W'][group],
      dest = (op >> 6) & 7
    return out(dest === 1 ? 'MOVEA' : 'MOVE', size, ea(size), ea(size, dest, d))
  }
  if (group === 4) {
    if (op === 0x4e66) return out('MOVE', null, 'A6', 'USP')
    if (op === 0x4e71) return out('NOP')
    if (op === 0x4e75 || op === 0x4e73) {
      flow = 'return'
      return out(op === 0x4e75 ? 'RTS' : 'RTE')
    }
    if ((op & 0xff80) === 0x4e80) {
      flow = op & 64 ? 'jump' : 'call'
      return out(op & 64 ? 'JMP' : 'JSR', null, ea('L'))
    }
    if ((op & 0xf1c0) === 0x41c0) return out('LEA', 'L', ea('L'), 'A' + d)
    if ((op & 0xffc0) === 0x4840) return mode ? out('PEA', 'L', ea('L')) : out('SWAP', null, 'D' + r)
    if ((op & 0xfb80) === 0x4880) {
      const size = op & 64 ? 'L' : 'W'
      if (!mode) return out('EXT', size, 'D' + r)
      const mask = w(),
        regs = []
      for (let i = 0; i < 16; i++)
        if (mask & (1 << (mode === 4 ? 15 - i : i))) regs.push((i < 8 ? 'D' : 'A') + (i & 7))
      const operands = [regs.join('/'), ea(size)]
      return out('MOVEM', size, ...(op & 1024 ? operands.reverse() : operands))
    }
    if ((op & 0xffc0) === 0x46c0) return out('MOVE', 'W', ea('W'), 'SR')
    if ((op & 0xffc0) === 0x40c0) return out('MOVE', 'W', 'SR', ea('W'))
    return out({ 2: 'CLR', 4: 'NEG', 6: 'NOT', 10: 'TST' }[condition], sz, ea())
  }
  if (group === 5) {
    if (sz) return out(op & 256 ? 'SUBQ' : 'ADDQ', sz, '#' + (d || 8), ea())
    if (mode !== 1) return out('S' + cc[condition], 'B', ea('B'))
    target = p + signed(w(), 16)
    flow = 'branch'
    return out(condition === 1 ? 'DBRA' : 'DB' + cc[condition], null, 'D' + r, hex(target))
  }
  if (group === 6) {
    target = p + (op & 255 ? signed(op, 8) : signed(w(), 16))
    flow = condition === 0 ? 'jump' : condition === 1 ? 'call' : 'branch'
    return out(
      condition === 0 ? 'BRA' : condition === 1 ? 'BSR' : 'B' + cc[condition],
      op & 255 ? 'B' : 'W',
      hex(target),
    )
  }
  if (group === 7) return out('MOVEQ', null, '#' + signed(op, 8), dr)
  if (group === 14) {
    const shift = ['AS', 'LS', 'ROX', 'RO'][(op >> 3) & 3] + (op & 256 ? 'L' : 'R')
    return out(shift, sz, op & 32 ? dr : '#' + (d || 8), 'D' + r)
  }
  if (!sz) {
    if (group === 8 || group === 12)
      return out((group === 8 ? 'DIV' : 'MUL') + (op & 256 ? 'S' : 'U'), 'W', ea('W'), dr)
    const size = op & 256 ? 'L' : 'W'
    return out({ 9: 'SUBA', 11: 'CMPA', 13: 'ADDA' }[group], size, ea(size), 'A' + d)
  }
  const args = [ea(), dr]
  return out(
    { 8: 'OR', 9: 'SUB', 11: op & 256 ? 'EOR' : 'CMP', 12: 'AND', 13: 'ADD' }[group],
    sz,
    ...(op & 256 ? args.reverse() : args),
  )
}

// Signed offsets in these tables are relative to the JMP instruction.
// The first three indirect jumps instead use entry points set in RAM
// or selected by the menu. Imported asset regions are excluded by the caller.
const jumps = [
  [0x2a0c, 6, 'Horizontal interrupt'],
  [0x2e18, 5, 'Solo display'],
  [0x3484, 6, 'Split display'],
  [0x4a28, 8, 'Skill assignment'],
  [0x5392, 16, 'Text substitution'],
  [0x7510, 20, 'Lemming state'],
  [0x8a1e, 16, 'Object contact'],
  [0x9152, 20, 'Solo pose'],
  [0x9fc0, 20, 'Split pose'],
  ...[
    0x9524, 0x9738, 0x9b3c, 0x9c14, 0x9cb0, 0x9d56, 0xa434, 0xa654, 0xa738, 0xa810, 0xa8ac, 0xa956,
  ].map((p) => [p, 4, 'Pixel alignment']),
  ...[0x974a, 0x97dc, 0x98f0, 0x99ec].map((p) => [p, 14, 'Clipped row count']),
  [0x101ee, 10, 'Intro movement'],
  [0x10626, 10, 'Intro pose'],
]
const embedded = [
  [0x28e, 0x2a8, 'Boot constants and bus addresses'],
  [0x2a8, 0x2c4, 'Initial video registers'],
  [0x2c4, 0x2ea, 'Z80 bootstrap'],
  [0x2ea, 0x2f6, 'Video clear commands'],
  [0x2f6, 0x2fa, 'PSG mute bytes'],
  [0x68e, 0x6a2, 'Menu entry points'],
  [0x794, 0x79c, 'Inset pointers'],
  [0x908, 0x912, 'Menu X positions'],
  [0x912, 0x9b2, 'Rating flip poses and delays'],
  [0xa9a, 0xa9e, 'Blink delays'],
  [0xd20, 0xd50, 'Title scroll parameters'],
  [0x150c, 0x1534, 'Initial menu state'],
  [0x1534, 0x1552, 'Zero tail after menu state'],
  [0x249c, 0x24b0, 'State to label offsets'],
  [0x24b0, 0x2504, 'HUD label glyphs'],
  [0x2a90, 0x2ab0, 'Controller lookup'],
  [0x2d92, 0x2dd2, 'HUD border tiles'],
  [0x3b78, 0x3b8c, 'Split display DMA registers'],
  [0x5152, 0x5172, 'Demo stage tables'],
  [0x5172, 0x5192, 'Demo music tables'],
  [0x5192, 0x51a2, 'Demo level numbers'],
  [0x51c4, 0x51dc, 'Rating tables'],
  [0x51dc, 0x51f4, 'Rating music pointers'],
  [0x6ae0, 0x6b06, 'VDP register defaults'],
  [0x712f, 0x7130, 'Font alignment'],
  [0x7838, 0x7848, 'Drowning offsets'],
  [0x7e30, 0x7e40, 'Climb offsets'],
  [0x8e5a, 0x8e86, 'Explosion cutout'],
  [0x8e86, 0x8f56, 'Floater frame and fall steps'],
  [0x8f56, 0x8ff6, 'Basher cutouts'],
  [0x8ff6, 0x905e, 'Miner cutouts'],
  [0x905e, 0x9060, 'Bridge brick'],
  [0x9060, 0x9064, 'Digger cutout'],
  [0x9210, 0x9222, 'Solo walking frames'],
  [0xa098, 0xa0aa, 'Split walking frames'],
  [0xc6e4, 0xc6f8, 'Plane addresses'],
  [0xc6f8, 0xc70c, 'Terrain directory addresses'],
  [0xc70c, 0xc716, 'Plane strides'],
  [0xc79c, 0xc7b0, 'Animation table pointers'],
  [0xc86c, 0xc88a, 'Exit, hatch and flame IDs'],
  [0xc88a, 0xc89e, 'Object directory pointers'],
  [0xdb16, 0xdb4e, 'Password key glyphs'],
  [0xe90a, 0xe91e, 'Finale graphics pointers'],
  [0xeaec, 0xebe8, 'Balloon motion script'],
  [0xec16, 0xec38, 'Initial balloon state'],
  [0xf925, 0xf926, 'Finale alignment'],
  [0xfa5e, 0xface, 'Seven title sprite poses'],
  [0xface, 0xfb06, 'Title sequence directory'],
  [0xfc1e, 0xfc96, 'Title DMA transfers'],
  [0xfc96, 0xfd76, 'Title DMA row addresses'],
  [0xfd76, 0xfd8a, 'Intro tile counts'],
  [0xfdec, 0xfe14, 'Intro tile pointers'],
  [0xfe14, 0xfe3c, 'Intro RAM destinations'],
  [0xfe96, 0xfeb6, 'Initial intro actor'],
  [0xfeb6, 0xfeda, 'Actor spawn offsets'],
  ...[0x1019c, 0x10790, 0x109f8].map((p) => [p, p + 32, 'Initial cutscene actor']),
  ...[
    [0xff90, 10, 'Intro 02 delays'],
    [0xffda, 24, 'Walk delays and X steps'],
    [0x1029c, 24, 'Walk delays and X steps'],
    [0x10302, 40, 'Turn poses and delays'],
    [0x1039a, 58, 'Leap delays and velocities'],
    [0x10438, 8, 'Intro 05 delays'],
    [0x1047a, 10, 'Intro 02 delays'],
    [0x104c2, 16, 'Reverse poses and delays'],
    [0x1050e, 4, 'Intro 06 delays'],
    [0x10546, 24, 'Ascent delays and Y steps'],
    [0x105da, 24, 'Walk delays and X steps'],
    [0x10852, 24, 'Ascent delays and Y steps'],
    [0x108ca, 24, 'Walk delays and X steps'],
    [0x1092a, 20, 'Held poses and delays'],
    [0x10b0a, 24, 'Finale walk and X steps'],
    [0x10b6c, 8, 'Finale delays'],
    [0x10f60, 12, 'Credits scroll steps'],
  ].map(([p, n, label]) => [p, p + n, label]),
  [0x12b9a, 0x12b9c, 'Z80 transfer count'],
]
const sections = [
  [0x200, 'Reset and console initialization'],
  [0x306, 'Exception loops'],
  [0x406, 'Startup and menu'],
  [0x9b2, 'Menu sprites and scroll'],
  [0x137a, 'Expansion port routines'],
  [0x1552, 'Sound test'],
  [0x16b6, 'Controller initialization'],
  [0x1726, 'Vertical interrupt and video transfers'],
  [0x1c6c, 'Palette and screen routines'],
  [0x1f7c, 'Stage initialization and game loop'],
  [0x2334, 'Status bar and map'],
  [0x29ba, 'Gameplay interrupts'],
  [0x2ab0, 'Controller reads'],
  [0x2dd2, 'Solo video update'],
  [0x342c, 'Split video update'],
  [0x4100, 'Controller polling and selection'],
  [0x4a00, 'Skill assignment'],
  [0x5052, 'Stage lookup and text expansion'],
  [0x570a, 'Results'],
  [0x5e82, 'Playfield and HUD setup'],
  [0x6762, 'Display positioning'],
  [0x6a84, 'Video transfers and decompression'],
  [0x6ed4, 'Font and text engine'],
  [0x72ca, 'Input and simulation dispatch'],
  [0x753c, 'Lemming actions'],
  [0x89b8, 'Object contact'],
  [0x8b4e, 'Terrain modification'],
  [0x9064, 'Solo sprite rendering'],
  [0x9ea4, 'Split sprite rendering'],
  [0xaa5e, 'Playfield drawing and scrolling'],
  [0xc356, 'Level decoding and object setup'],
  [0xd28e, 'Password selection and validation'],
  [0xe3f8, 'Sega and opening scenes'],
  [0xe90a, 'Finale and balloon'],
  [0xf926, 'Title sequence'],
  [0xfd8a, 'Intro actor animation'],
  [0x10bcc, 'Rating clear and credits'],
  [0x110d6, 'Graphics decompression and interrupts'],
  [0x12448, 'Sound driver initialization and requests'],
]
export function program(bytes, mixed) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = embedded.map(([start, end, label]) => ({ start, end, label }))
  const indirect = new Map([[0x68c, Array.from({ length: 5 }, (_, i) => view.getUint32(0x68e + 4 * i))]])
  for (const [p, n, label] of jumps) {
    tables.push({ start: p + 4, end: p + 4 + n * 2, label: label + ' dispatch' })
    indirect.set(
      p,
      Array.from({ length: n }, (_, i) => p + view.getInt16(p + 4 + i * 2)),
    )
  }
  const remaining = new Uint8Array(0x12b9c)
  for (const r of mixed) remaining.fill(1, r.start, r.end)
  for (const t of tables) {
    if (!remaining.subarray(t.start, t.end).every(Boolean)) throw Error('Overlapping table ' + t.label)
    remaining.fill(0, t.start, t.end)
  }
  const blocks = [],
    lines = new Map()
  for (let p = 0; p < remaining.length; ) {
    if (!remaining[p]) {
      p++
      continue
    }
    const label = sections.findLast(([x]) => p >= x)[1]
    const start = p
    do {
      const i = instruction(view, p)
      if (!remaining.subarray(p, i.end).every(Boolean))
        throw Error('Instruction overlaps data at ' + hex(p))
      lines.set(p, i)
      p = i.end
    } while (remaining[p] && !sections.some(([x]) => x === p))
    blocks.push({ start, end: p, label })
  }
  const writers = resolveInterrupts(lines, indirect)
  const vectors = Array.from({ length: 63 }, (_, i) => view.getUint32(4 + 4 * i))
  const { reached, returns, slots, exits } = paths(lines, indirect, vectors)
  const dispatch = [...indirect].map(([start, targets]) => ({
    start,
    targets,
    label:
      { 0x68c: 'Menu destinations', 0x1730: 'Vertical interrupt', 0x29de: 'Horizontal interrupt' }[
        start
      ] || tables.find((t) => t.start === start + 4).label,
  }))
  for (const i of lines.values())
    if (
      (i.name === 'JMP' || i.name === 'JSR') &&
      !i.args.endsWith('(PC)') &&
      i.args.includes('(') &&
      !indirect.has(i.start)
    )
      throw Error('Unresolved jump')
  const detached = []
  for (const i of lines.values()) {
    if (reached.has(i.start)) continue
    if (detached.at(-1)?.end === i.start) detached.at(-1).end = i.end
    else detached.push({ start: i.start, end: i.end })
  }
  for (const r of detached) {
    r.label =
      r.start < 0x406
        ? 'Unassigned exception stubs. Each loads a diagnostic number and branches back to itself.'
        : outsideNotes.get(r.start)
    if (!r.label) throw Error('Unreviewed program range')
  }
  return {
    entryCheck: checkEntries(view, lines, indirect, reached, detached),
    lines,
    indirect,
    dispatch,
    returns,
    slots,
    exits,
    writers,
    blocks,
    tables: tables.sort((a, b) => a.start - b.start),
    detached,
    reached,
  }
}
