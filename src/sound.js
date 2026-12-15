// The sound CPU sees a 32 KiB bank at $8000. Only alter the emulator's
// private copy, reloading it from the original for each audition.
export function startSound(
  player,
  bytes,
  { bank = 0, code, kind, offset, solo, patch, target, full, sourceCode, driver },
) {
  const copy = new Uint8Array(player.memory.buffer, player.cartridge(), bytes.length)
  copy.set(bytes)
  if (kind || solo !== undefined) {
    const base = 0xe0000 + bank * 32768
    const pointer = (at, value) => copy.set([value & 255, 128 | ((value >> 8) & 127)], base + at)
    if (kind === 'Restored') {
      if (target) pointer(patch - base, target - base)
      else copy[patch] = 0xed
      if (full) {
        player.play(bank, sourceCode)
        return
      }
      // Shorten the long introduction only in solo preview.
      if (offset === 0xe3170 || offset === 0xea4cc) {
        copy[patch - 1] = 1
        copy[patch - 3] = 1
      }
    }
    if (solo !== undefined) {
      copy.set(bytes.subarray(solo, solo + 5), base + 0x7000)
      copy[base + 0x7005] = 255
      pointer(4, 0x7000)
    } else if (kind === 'Volume' || kind === 'Pitch') {
      // Standard FM reference tone. Only its envelope or vibrato pointer varies.
      const cue = 0x7000
      copy.set(
        [6, 128, 0, 6, 240, 255, 0xe3, 0xc0, 0xe0, 0x72, 0x81, 0xfe, 0x1c, 0x83, 0xe2, 0x05],
        base + cue,
      )
      let n = cue + 16
      if (kind === 'Volume') {
        if (driver) copy.set([offset - 0x12b9c, (offset - 0x12b9c) >> 8], base + cue + 12)
        else if (bytes[offset] >= 128) {
          // Increment-only curves need an audible initial level.
          copy.set([0, 255], base + cue + 64)
          pointer(cue + 66, offset - base)
          pointer(cue + 12, cue + 64)
        } else pointer(cue + 12, offset - base)
      } else {
        copy.set([0xf9, 0], base + n)
        pointer(n + 2, offset - base)
        n += 4
      }
      copy.set([0x30, 80, 0xff], base + n)
      pointer(4, cue)
    } else if (kind === 'Voice') {
      // Reuse channel 6's initialization and note command from secondary cue 0.
      // Redirect just its voice pointer and play a common reference note.
      const cue = 0x7000
      copy.set(bytes.subarray(base + 0x335, base + 0x33b), base + cue)
      copy.set(bytes.subarray(base + 0x341, base + 0x354), base + cue + 6)
      pointer(cue + 3, cue + 6)
      pointer(cue + 14, offset - base)
      copy.set([0x08, 0x30, 0x28, 0xff], base + cue + 21)
      pointer(4, cue)
    } else pointer(4, offset - base)
    player.play(bank, 1)
  } else player.play(bank, code)
}

export function instruments(bytes, add) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const le = (p) => view.getUint16(p, true)

  // Reserved register bits in DT/MUL, TL, RS/AR, AM/D1R, D2R, SL/RR, SSG, FB/ALG.
  const masks = [0x80, 0x80, 0x20, 0x60, 0xe0, 0, 0xf0]
  const valid = (p) =>
    bytes.subarray(p, p + 28).every((n, i) => !(n & masks[i >> 2])) && !(bytes[p + 28] & 192)
  const serial = (i) => String(i).padStart(3, '0')
  const copies = new Map()
  for (let bank = 0; bank < 2; bank++) {
    const base = 0xe0000 + bank * 32768
    const ptr = (p) => base + (le(base + p) & 0x7fff)
    const voices = new Map()
    const block = (start, end, source) => {
      for (let offset = start; offset < end; offset += 30) {
        if (!valid(offset)) throw Error('Invalid FM patch')
        const id = serial(voices.size + 1)
        const key = bytes.subarray(offset, offset + 30).join(',')
        const a = add('Instruments', 'Voice ' + bank + ' · ' + id, offset, source, {
          bank,
          kind: 'Voice',
          length: 30,
          links: [],
          refs: [],
          copyOf: copies.get(key),
          algorithm: bytes[offset + 28] & 7,
          feedback: bytes[offset + 28] >> 3,
          transpose: view.getInt8(offset + 29),
        })
        if (!a.copyOf) copies.set(key, a)
        voices.set(offset, a)
      }
    }
    block(0x172 + base, base + 0x316, 'Shared voices')
    const tracks = new Set(Array.from({ length: 15 }, (_, i) => ptr(4 + i * 2)))
    for (const end of tracks) {
      let p = end
      while (valid(p - 30)) p -= 30
      block(p, end, 'Music voices')
    }
    const end = ptr(34) - 8
    block(end - 12 * 30, end, 'Effect voices')
    // Direct E0 + little-endian address matches are evidence, not execution traces.
    for (let p = base; p < base + 32766; p++) {
      if (bytes[p] === 224 && bytes[p + 2] >= 128) voices.get(ptr(p + 1 - base))?.refs.push(p)
    }
  }
  // Both banks repeat this secondary table and its channel programs byte for byte.
  const start = 0xe0000
  if (!bytes.subarray(start + 0x120, start + 0x7b4).every((v, i) => bytes[start + 0x8120 + i] === v))
    throw Error('Different secondary banks')
  for (let i = 0; i < 41; i++) {
    const offset = start + (le(start + 0x120 + i * 2) & 32767)
    const silent = bytes[start + (le(offset + 3) & 32767)] === 255
    add(
      'Instruments',
      (silent ? 'Channel stop ' : 'Cue ') + String(i).padStart(2, '0'),
      offset,
      silent ? 'Stops' : 'Secondary cues',
      { kind: 'Cue', bank: 0, code: i, links: [], silent },
    )
  }
}

// Search the entire two sequencer banks for complete, unlisted channel
// programs. Ignore suffixes of multi-channel headers. "Unlisted" only
// describes membership in the two known pointer tables.
export function scanChannels(bytes, add) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const headers = []
  for (let bank = 0; bank < 2; bank++) {
    const base = 0xe0000 + 32768 * bank
    const ptr = (p) => base + view.getUint16(p, true) - 32768
    const listed = new Set()
    for (let p = base + 4; p < base + 0x172; p += 2) listed.add(ptr(p))
    const tails = new Set()
    for (let start = base; start < base + 32762; start++) {
      if (tails.has(start)) continue
      const channels = []
      let p = start
      while (
        p + 5 < base + 32768 &&
        bytes[p] <= 18 &&
        bytes[p + 1] >= 128 &&
        bytes[p + 1] <= 143 &&
        bytes[p + 2] < 6
      ) {
        const address = ptr(p + 3)
        if (address <= base || address >= base + 32768) break
        channels.push({ id: bytes[p], mode: bytes[p + 1], slot: bytes[p + 2], address })
        p += 5
      }
      if (!channels.length || bytes[p] !== 255) continue
      for (let q = start + 5; q < p; q += 5) tails.add(q)
      const entry = { start, end: p + 1, channels, listed: listed.has(start) }
      headers.push(entry)
      if (entry.listed) continue
      const silent = channels.every((c) => bytes[c.address] === 255)
      const twin =
        bank && headers.find((h) => h.start === start - 32768 && !h.listed && start < base + 0x7b4)
      if (twin) {
        twin.asset.mirror = start
        continue
      }
      const refs = []
      for (let q = base; q < base + 32767; q++) if (ptr(q) === start) refs.push(q)
      entry.asset = add(
        'Instruments',
        (silent ? 'Unlisted stop' : 'Unlisted cue') + ' · ' + start.toString(16).toUpperCase(),
        start,
        'Unlisted',
        {
          kind: 'Unlisted',
          bank,
          links: [],
          silent,
          refs,
        },
      )
    }
  }
  return headers
}
