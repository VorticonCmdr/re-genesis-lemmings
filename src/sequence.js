import { forcedRelease, driver } from './release.js'
// The Z80 interpreter dispatches through $0AC8 (FM) and $0A78 (PSG).
// A note's length depends on EE/ED. Calls have a single saved return
// address and the two counted branches have separate counters.
const operations = [
  'Priority',
  'Priority',
  'Voice',
  'Gate',
  'Level',
  'Pan',
  'RAM voice',
  'Cue levels',
  'Cue level',
  'Notes',
  'Cues',
  'Slide',
  'Detune',
  'Transpose',
  'Clear release',
  'Explicit lengths',
  'Fixed length',
  'Hold',
  'Return',
  'Call',
  'Jump',
  'Loop B',
  'Loop A',
  'Retrigger',
  'Legato',
  'Pitch off',
  'Pitch delay',
  'Pitch curve',
  'Rest',
  'Rest envelope',
  'Release time',
  'Release envelope',
  'Attack envelope',
  'End',
]
const operands = [
  1, 1, 2, 1, 1, 1, 1, 0, 1, 0, 0, 2, 1, 1, 0, 0, 1, 0, 0, 2, 2, 3, 3, 0, 0, 0, 1, 3, 0, 2, 1, 2, 2, 0,
]
const hex = (n) => '$' + n.toString(16).toUpperCase()
export function sequences(bytes, headers, data, add) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ptr = (p) => {
    const v = view.getUint16(p, true)
    return v < 32768 ? null : (p & ~32767) + v - 32768
  }
  const voices = new Map(data.Instruments.filter((a) => a.kind === 'Voice').map((a) => [a.offset, a]))
  const cues = data.Instruments.filter((a) => a.kind === 'Cue')
  for (const a of [...voices.values(), ...cues]) a.commands = []
  const events = new Map(),
    curves = new Map(),
    issues = []

  function curve(start, pitch, reference) {
    if (start === null) return
    if (!curves.has(start)) curves.set(start, { start, pitch, refs: [] })
    const c = curves.get(start)
    if (c.pitch !== pitch) throw Error('Ambiguous envelope')
    if (reference !== undefined && !c.refs.includes(reference)) c.refs.push(reference)
  }
  function channel({ address, id }, header, alternate = false) {
    const path = [],
      seen = new Set(),
      repeat = [0, 0]
    let p = address,
      ret = 0,
      fixed = 0,
      drum = false,
      level = false
    while (true) {
      const key = [p, ret, fixed, drum, level, ...repeat].join(',')
      if (seen.has(key)) break
      seen.add(key)
      if (seen.size > 50000 || p >> 15 !== address >> 15) throw Error('Invalid sequence ' + hex(p))
      const c = bytes[p],
        a = bytes[p + 1]
      let n = 1,
        name,
        target,
        asset,
        detail = ''
      if (c < 0xd8) {
        if (c >= 160 || (c >= 128 && id < 12)) throw Error('Bad note at ' + hex(p))
        if (drum && c < 128) {
          name = 'Cue ' + c
          asset = cues[c - 1]
          if (!asset) {
            // The driver subtracts one before indexing the pointer table at $8120.
            target = (p & ~32767) + 0x120 + 2 * (c - 1)
            if (!events.has(p))
              issues.push({
                start: p,
                label:
                  'Cue ' +
                  c +
                  ' reads ' +
                  hex(target) +
                  ' outside the table. The word points to Z80 code at $0E11.',
              })
          }
          if (level) n++
        } else name = c >= 128 ? 'PSG period ' + (c - 128) : 'Note ' + c
      } else {
        name = operations[c - 0xde]
        n += operands[c - 0xde]
        if (!name) throw Error('Unknown command at ' + hex(p))
        if (id >= 12 && c >= 0xe0 && c <= 0xe4) detail = 'Operand skipped by PSG'
        if (c === 0xe5 || c === 0xe6) level = c === 0xe5
        if (c === 0xe7 || c === 0xe8) drum = c === 0xe8
        if (c === 0xed || c === 0xee) fixed = c === 0xee ? a : 0
        if (c === 0xe0) {
          target = ptr(p + 1)
          asset = voices.get(target)
          if (!asset) throw Error('Unknown voice ' + hex(target))
        }
        if ([0xf9, 0xfb, 0xfd, 0xfe].includes(c)) {
          target = ptr(p + (c === 0xf9 ? 2 : 1))
          curve(target, c === 0xf9, p)
        }
        if (c === 0xf1 || c === 0xf2) target = ptr(p + 1)
        if (c === 0xf3 || c === 0xf4) {
          target = ptr(p + 2)
          detail = '×' + (a + 1)
        }
        if (c === 0xf0 && ret) target = ret
        if (c === 0xf9) detail = 'delay ' + a
        if (c === 0xfb && target === null) detail = 'Z80 RAM $0000'
      }
      if (c < 0xd8 || c === 0xe9 || c === 0xef || c === 0xfa) {
        const ticks = fixed || bytes[p + n++]
        detail = (ticks || 256) + ' ticks'
      }
      if (asset && !alternate) {
        if (!asset.commands.includes(p)) asset.commands.push(p)
        target = asset.offset + (asset.kind === 'Cue' && p >= 0xe8000 ? 32768 : 0)
      }
      let ev = events.get(p)
      if (!ev) {
        ev = { start: p, end: p + n, name, target: c === 0xf0 ? undefined : target, detail, headers: [] }
        events.set(p, ev)
      }
      if (ev.end !== p + n) throw Error('Conflicting sequence lengths at ' + hex(p))
      if (c === 0xf0 && !alternate) {
        // The driver clears the saved high byte on return. A second
        // return without a call falls through to the next command.
        ev.returns ??= []
        const dest = ret || p + n
        if (!ev.returns.includes(dest)) ev.returns.push(dest)
      }
      if (alternate && !ev.headers.length) ev.dormant = true
      else if (!alternate && !ev.headers.includes(header)) ev.headers.push(header)
      path.push(p)
      if (c === 0xff) break
      if (c === 0xf0 && ret) {
        p = ret
        ret = 0
      } else if (c === 0xf1) {
        ret = p + n
        p = target
      } else if (c === 0xf2) p = target
      else if (c === 0xf3 || c === 0xf4) {
        const j = c - 0xf3
        repeat[j] = repeat[j] ? repeat[j] - 1 : a
        p = repeat[j] ? target : p + n
      } else p += n
    }
    return [...new Set(path)]
  }
  for (const h of headers) {
    for (const c of h.channels) c.events = channel(c, h.start)
  }
  // Four non-fallthroughs leave intact instructions and phrases behind.
  // Each starts with explicit lengths. The original controller can be
  // heard separately from the narrowly redirected channel.
  for (const [number, id, offset, length, patch, target, why] of [
    [
      9,
      2,
      0xe2873,
      1,
      0xe2871,
      0xe286d,
      'A counted loop jumps into the next bass phrase. Redirecting it to the preceding note lets the skipped return run.',
    ],
    [
      11,
      4,
      0xe3170,
      101,
      0xe316e,
      0xe316a,
      'Channel 4 branches into channel 1 at $0E2FAA. A local loop at $0E316A exposes a 101-byte part with a different pickup.',
    ],
    [
      12,
      1,
      0xe3514,
      3,
      0xe3513,
      0,
      'A stop precedes a jump to the melody at $0E3440. Replacing the stop with the explicit-duration command lets this channel join the melody.',
    ],
    [
      18,
      13,
      0xea4cc,
      9,
      0xea4ca,
      0xea4c6,
      'The PSG loop jumps into a neighboring part. A local loop at $0EA4C6 exposes two calls to $0EA470 and a repeat.',
    ],
  ]) {
    const original = data.Music[number - 1],
      index = original.channels.findIndex((c) => c.id === id)
    const source = original.channels[index]
    const path = channel({ address: offset, id }, original.offset, true)
    const a = add('Music', original.name + ' · channel ' + id, offset, 'Reconstructions', {
      bank: original.bank,
      kind: 'Restored',
      original,
      links: [],
      length,
      patch,
      target,
      solo: original.offset + 5 * index,
      channels: [{ ...source, events: path }],
      explanation: why,
    })
    original.alternate = a
  }
  // Additional complete curve blocks between the traversed channels.
  // They use the same terminators and relative loop points as their siblings.
  for (const p of [
    0xe0879, 0xe0887, 0xe0f94, 0xe0fab, 0xe14ed, 0xe1638, 0xe355f, 0xe356d, 0xe8bd6, 0xe8be4, 0xea4e8,
    0xea4f6, 0xeac24, 0xebb0f, 0xebfd5, 0xec80d, 0xe3717, 0xec984,
  ])
    curve(p, false)
  for (const p of [
    0xe0b8e, 0xe0fb8, 0xe1511, 0xe1d60, 0xe20b6, 0xe23c1, 0xe274b, 0xe2dd8, 0xe3583, 0xe8bfa, 0xea50c,
    0xeac3a, 0xebfe2, 0xec7dd,
  ]) {
    curve(p, false)
    curve(p + 5, false)
  }
  for (const p of [0xe0892, 0xe0fd6, 0xe8c0b, 0xea52a, 0xec000]) curve(p, true)
  const copies = new Map()
  for (const c of [...curves.values()].sort((a, b) => a.start - b.start)) {
    const { start, pitch, refs } = c
    let p = start,
      loop,
      pattern = [],
      value = 0
    while (p - start < 256) {
      const x = bytes[p++]
      if (x === (pitch ? 128 : 255)) {
        loop = ptr(p)
        p += 2
        if (loop === null || loop < start || loop >= p - 3)
          throw Error('Invalid curve loop ' + hex(start))
        break
      }
      const change = !pitch && x >= 128
      // For these two records a delta takes its count from the apparent
      // loop marker. Their last delta consumes a byte in the next asset.
      if (change && bytes[p] === 255 && ptr(p + 1) === p - 1) {
        c.trace = forcedRelease(bytes, start)
        pattern.push(
          ...c.trace.steps
            .slice(1, 4)
            .map((s) => ({ value: s.value, ticks: s.duration, change: bytes[s.offset] >= 128 })),
        )
        c.channels = []
        for (const track of data.Music.filter((a) => !a.original)) {
          for (const channel of track.channels) {
            if (!channel.events.some((q) => refs.includes(q))) continue
            if (channel.events.some((q) => bytes[q] === 0xfc)) throw Error('Release time is programmed')
            c.channels.push({ track: track.id, id: channel.id })
          }
        }
        p += 3
        break
      }
      const ticks = change ? bytes[p++] || 256 : 1
      value = pitch ? (x << 24) >> 24 : change ? Math.min(127, value + (x & 127)) : x
      pattern.push({ value, ticks, change })
      if (ticks === 256 && !(bytes[p] === 255 && ptr(p + 1) >= start && ptr(p + 1) < p)) break
    }
    if (p - start >= 256) throw Error('Unbounded curve ' + hex(start))
    Object.assign(c, { end: p, loop, pattern })
    const key = [
      pitch,
      loop === undefined ? -1 : loop - start,
      ...bytes.subarray(start, loop === undefined ? p : p - 2),
    ].join(',')
    const copyOf = copies.get(key)
    const kind = pitch ? 'Pitch' : 'Volume'
    const a = add(
      'Envelopes',
      c.trace ? 'Release · ' + (start === 0xebb14 ? 'Track 24' : 'Track 25') : kind + ' · ' + hex(start),
      start,
      pitch ? 'Pitch' : 'Volume',
      {
        kind,
        bank: start >= 0xe8000 ? 1 : 0,
        links: [],
        silent: !pitch && pattern[0]?.value === 127,
        length: p - start,
        commands: refs,
        loop,
        pattern,
        copyOf,
        trace: c.trace,
        releaseChannels: c.channels,
      },
    )
    if (!copyOf) copies.set(key, a)
  }
  for (const a of data.Envelopes) {
    a.unreferenced = !a.commands.length
    a.noMatch =
      a.unreferenced &&
      !data.Envelopes.some((v) => (v.copyOf || v) === (a.copyOf || a) && v.commands.length)
  }
  const mute = driver + view.getUint16(driver + 0x274, true)
  const dest = driver + view.getUint16(mute + 2, true)
  if (dest !== mute || bytes[mute + 1] !== 255 || bytes[mute] !== 127)
    throw Error('Driver default envelope changed')
  add('Envelopes', 'Default mute', mute, 'Driver', {
    kind: 'Volume',
    driver: true,
    silent: true,
    length: 4,
    loop: dest,
    pattern: [{ value: bytes[mute], ticks: 1 }],
    commands: [],
    links: [],
    refs: [driver + 0x273, driver + 0x314],
  })
  const tails = []
  for (const base of [0xe3712, 0xec97f]) {
    for (const p of [base, base + 0x312, base + 0x328]) {
      if (bytes[p] !== 255) throw Error('Missing stream end')
      tails.push(p)
    }
  }
  const dispatch = ['FM', 'PSG'].flatMap((chip, index) =>
    Array.from({ length: 40 }, (_, i) => {
      const entry = driver + (index ? 0xa78 : 0xac8) + 2 * i
      const target = driver + view.getUint16(entry, true)
      const opcode = 0xd8 + i
      return { chip, opcode, entry, target, jump: driver + (index ? 0x834 : 0x473) }
    }),
  )
  return { events, curves, issues, tails, dispatch }
}
