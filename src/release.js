// The FM interpreter at Z80 $05CA consumes FF as an ordinary count when
// it follows a delta. Only FF at the start of an operation branches.
// Keep the forced reads separate from the physical ownership of each byte.
export const driver = 0x12b9c
export function forcedRelease(bytes, start) {
  const toRom = (z) => {
    if (z >= 0x8000 && z <= 0xffff) return 0xe0000 + z
    if (z >= 0 && z < 0x121d) return driver + z
    throw Error('Envelope left the known driver image')
  }
  const read = (z) => bytes[toRom(z)]
  const steps = [],
    jumps = [],
    seen = new Set()
  let z = start - 0xe0000,
    value = 127,
    ticks = 0,
    hash = 2166136261,
    loop
  for (let n = 0; n < 4096; n++) {
    const pos = z,
      x = read(z++)
    if (x === 255) {
      z = read(z) + 256 * read(z + 1)
      jumps.push({ tick: ticks + 1, source: toRom(pos), target: toRom(z) })
      if (seen.has(z)) loop = toRom(z)
      continue
    }
    seen.add(pos)
    const duration = x < 128 ? 1 : read(z++) || 256
    value = x < 128 ? x : Math.min(127, value + (x & 127))
    steps.push({ tick: ticks + 1, offset: toRom(pos), duration, value, next: toRom(z) })
    // Digest the four channel bytes $12..$15 after every update for
    // comparison with the native Z80 execution in test/releases.c.
    for (let count = duration; count > 0; count--) {
      for (const byte of [z & 255, z >> 8, value, count & 255])
        hash = Math.imul(hash ^ byte, 16777619) >>> 0
    }
    ticks += duration
    if (loop !== undefined) {
      if (value !== steps.find((s) => s.offset === loop).value)
        throw Error('Envelope loop value changed')
      return { steps, jumps, ticks, loop, hash }
    }
  }
  throw Error('No stable release loop')
}
