import { program } from './m68k.js'
import { pageRanges } from './pages.js'

// Read each final record through its own format. Do not decide the length
// from the first zero or FF, both of which also occur inside sound data.
function audioBoundaries(b, data, sound) {
  return [0, 1, 2, 3].map((bank) => {
    const a = data.Sounds.filter((a) => a.bank === bank).at(-1)
    const base = 0xe0000 + bank * 32768
    const event = bank < 2 ? sound.events.get(a.channels.at(-1).events[1]) : null
    if (bank < 2 && (event?.name !== 'Jump' || !event.headers.includes(a.offset)))
      throw Error('Unexpected final sequence')
    const end = event ? event.end : a.sample + a.size
    const padding = end % 2
    const fill = end + padding
    if ((padding && b[end] !== 0) || !b.subarray(fill, base + 32768).every((x) => x === 255))
      throw Error('Unexpected sound bank boundary')
    return {
      bank,
      name: a.name,
      asset: a.id,
      end,
      padding,
      fill,
      jump: event?.start,
      target: event?.target,
      sample: a.sample,
      size: a.size,
      count: a.sample ? a.offset + 12 : undefined,
    }
  })
}

// Aggregate observations for the CRC-checked cartridge only. Reproduce
// with test/gameplay.py, test/paths.py and test/boundaries.c.
const playbackCheck = {
  emulator: 'Genesis Plus GX',
  revision: '51348f65738b0c75f4b8b4488fbc67645e3769af',
  frames: 120200,
  distinctPCs: 11626,
  detachedExecutions: 0,
  extraWatchedReads: 0,
  routes: ['All eight demos', 'Solo', 'Split-screen', 'Password', 'Menu option'],
}

// Mark regions from the same decoded records used by the viewer. References
// overlap (shared maps, art, voices), so count each physical byte only once.
function coverage(b, data, streams, headers, sound) {
  const marks = new Uint16Array(b.length)
  const types = [null]
  const ids = new Map()
  function span(start, end, label, kind = 'Indexed') {
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end > marks.length ||
      end <= start
    )
      throw Error('Invalid span ' + label)
    const key = kind + label
    if (!ids.has(key)) ids.set(key, types.push({ label, kind }) - 1)
    marks.fill(ids.get(key), start, end)
  }
  const word = (p) => 256 * b[p] + b[p + 1]
  span(0, 512, 'Vectors and header', 'Program')
  span(0x12b9c, 0x12b9c + word(0x12b9a) + 1, 'Z80 driver', 'Program')
  span(0x1276a, 0x1279e, 'Music selection table')
  span(0x1294a, 0x12b9a, 'Effect selection tables')
  span(0xd50, 0x137a, 'Scrolling text')
  span(0x5458, 0x5488, 'Rating labels')
  span(0xdb4e, 0xdb94, 'Password alphabet and conversion tables')
  span(0x724a, 0x72ca, 'Font lookup')
  span(0x147c, 0x150c, 'Menu sprite definitions')
  span(0xa9e, 0xb0e, 'Menu frame tables')
  span(0x64be, 0x6632, 'Skill bar maps')
  span(0xece4, 0xee8c, 'Balloon animation tables')
  for (const [p, end] of pageRanges) span(p, end, 'Text layouts')
  for (const a of data.Levels) {
    span(a.offset, a.offset + 48, 'Stage records')
    span(a.address, a.mapEnd, 'Map records')
  }
  span(0x165e0, 0x166a8, 'Level music IDs')
  span(0x28d00, 0x29d7a, 'Sprite mappings')
  span(0x29d7a, 0x2a7d4, 'Object descriptors')
  span(0x2b7b6, 0x2c5b6, 'HUD tiles')
  span(0x2c98a, 0x2ca8a, 'Button tiles')
  span(0x3052e, 0x30f92, 'Menu tile maps')
  span(0x340a4, 0x34484, 'Interface tiles')
  span(0x34484, 0x344a4, 'Duplicate two-player tile')
  span(0x6a64, 0x6a84, 'Two-player tile')
  span(0x6386, 0x64be, 'Two-player sprite definitions')
  span(0x6236, 0x6386, 'Two-player position tables')
  span(0x1e28, 0x1f3c, 'Title text sprite mappings')
  span(0x1f3c, 0x1f7c, 'Demo pointers')
  span(0x35386, 0x353c2, 'Ribbon mappings')
  for (const a of data.Graphics) if (a.tileOffset) span(a.offset, a.tileOffset, 'Screen tile maps')
  for (const { start, end } of streams.values()) span(start, end, 'Compressed graphics')
  for (const a of data.Palettes) span(a.offset, a.offset + 2 * a.colors.length, 'Color tables')
  for (const a of data.Demos) span(a.offset, a.second + a.secondary.length, 'Demo slots')
  span(0x40000, 0x40000 + data.Terrain.length * 4, 'Terrain index')
  span(0x40444, 0x40644, 'Blast mask')
  for (const a of data.Sprites) {
    if (
      ['Blue team', 'Green team', 'Masks', 'Interface'].includes(a.group) &&
      (a.offset >= 0x40644 || a.offset === 0x9e40)
    )
      span(
        a.offset,
        a.offset + (a.frames * a.width * a.height) / 2,
        a.group === 'Masks' ? 'Animation masks' : 'Animation strips',
      )
  }
  let p = 0x4c964
  for (let i = 0; i < 5; i++) p += 2 + word(p)
  span(0x4c964, p, 'Special maps')
  span(0x80000, 0x80000 + 53 * 160, 'Particle positions')
  for (const a of data.Terrain)
    for (let i = 0; i < 3; i++) {
      const p = a.offset + i * a.stride
      span(p, p + (a.width * a.height) / 8, 'Landscape planes')
    }
  for (const a of data.Objects) span(a.offset, a.offset + a.frames * a.stride, 'Object frames')
  span(0x9fd12, 0xa0092, 'Duplicate flag frames')
  const bankEnds = audioBoundaries(b, data, sound)
  for (const { bank: i, end } of bankEnds.slice(0, 2)) {
    const base = 0xe0000 + i * 32768
    span(base, end, 'Sequencer bank ' + i, 'Mixed audio')
    span(base, base + 0x172, 'Sound pointers')
    for (const a of data.Instruments)
      if (a.bank === i && a.kind === 'Voice') span(a.offset, a.offset + 30, 'FM voices')
  }
  for (const h of headers) span(h.start, h.end, 'Channel headers')
  for (const a of data.Sounds.filter((a) => a.sample)) {
    const base = 0xe0000 + a.bank * 32768
    if (a.code === 1) span(base, a.offset, 'PCM pointers')
    span(a.offset, a.sample + a.size, 'Sample programs and PCM')
  }
  for (const t of bankEnds) if (t.padding) span(t.end, t.end + 1, 'Zero after ' + t.name, 'Bank tails')
  const mixed = []
  for (let i = 0; i < 0x12b9c; ) {
    if (marks[i]) {
      i++
      continue
    }
    const start = i
    while (i < 0x12b9c && !marks[i]) i++
    mixed.push({ start, end: i })
  }
  const code = program(b, mixed)
  for (const t of code.blocks) span(t.start, t.end, t.label, '68000 code')
  for (const t of code.tables) span(t.start, t.end, t.label, 'Embedded data')
  const audioSpan = (start, end, label, kind = 'Sequence') => {
    for (let i = start; i < end; i++)
      if (types[marks[i]]?.kind !== 'Mixed audio') throw Error('Sound overlap at ' + i.toString(16))
    span(start, end, label, kind)
  }
  for (const e of sound.events.values())
    audioSpan(e.start, e.end, e.dormant ? 'Skipped commands' : 'Channel commands')
  for (const c of sound.curves.values())
    audioSpan(c.start, c.end, c.pitch ? 'Pitch curve' : 'Volume envelope', 'Curves')
  for (const p of sound.tails) audioSpan(p, p + 1, 'Extra end byte')
  const ranges = [],
    totals = {}
  for (let start = 0; start < b.length; ) {
    let end = start + 1
    while (end < b.length && marks[end] === marks[start]) end++
    let type = types[marks[start]]
    if (type?.kind === 'Mixed audio' || (!type && start < 0x12b9c))
      throw Error('Missing program coverage at ' + start.toString(16))
    if (!type) {
      if (b.subarray(start, end).every((v) => v === 255)) type = { label: 'FF fill', kind: 'Fill' }
      else type = { label: 'Unclassified bytes', kind: 'Unresolved' }
    }
    const size = end - start
    ranges.push({ start, end, size, ...type })
    totals[type.kind] = (totals[type.kind] || 0) + size
    start = end
  }
  const bootCheck = {
    start: 0x200,
    end: b.length,
    words: (b.length - 512) / 2,
    expected: word(0x18e),
    compare: 0x1d9c,
    read: 0x1de0,
    flag: 0xfffe0a,
    result: 0xfff9d0,
  }
  return { ranges, totals, code, sound, bankEnds, bootCheck, playbackCheck }
}

export function review(b, data, streams, headers, sound) {
  const findings = []
  const note = (a, finding, evidence) => {
    if (!a) throw Error('Missing audit entry')
    Object.assign(a, { finding, evidence })
    findings.push(a)
  }
  const graphic = (p) => data.Graphics.find((a) => a.offset === p)
  for (const a of data.Music.filter((a) => a.original))
    note(
      a,
      'Skipped music',
      a.explanation +
        ' Original playback skipped these bytes in a 92-second driver trace. The reconstruction changes only the emulator copy. Solo previews may shorten the introduction.',
    )
  for (const a of data.Envelopes.filter((a) => a.trace)) {
    note(
      a,
      'Release endings',
      'FM channels 3 and 4 set this release pointer with $FD but never set a release time with $FC. Zero time skips release. The original track never reads these five bytes as an envelope.',
    )
  }
  note(
    data.Envelopes.find((a) => a.driver),
    'Driver data',
    'The sound driver initializes both FM and PSG channels with this four-byte mute loop. The Z80 stores it at $0332. It also ends the forced Track 25 trace.',
  )
  for (const a of data.Sprites) {
    if (a.stepStride)
      note(
        a,
        'Motion scripts',
        a.offset < 0x8000
          ? 'Signed horizontal offsets from ' +
              (a.offset === 0x7838
                ? 'the drowning routine at $00785C'
                : 'the climbing routine at $007DF2') +
              '. The preview places the anchor at x = 8.'
          : 'The preview follows the pose table one entry per frame. See the script for original delay counters and motion. Actor position and state transitions depend on the scene.',
      )
    if (a.group === 'Terrain masks')
      note(
        a,
        'Embedded art',
        'Each 16-bit row controls which terrain pixels the game changes. The leftmost pixel is the high bit.',
      )
    if (a.offset === 0x24b0)
      note(
        a,
        'Embedded art',
        'Eleven seven-tile status labels follow a blank row. The viewer reads the glyph numbers through the font lookup at $00724A.',
      )
    if (a.offset === 0x8e86)
      note(
        a,
        'Embedded art',
        'The table pairs each pose with a signed vertical step. Previewed in place using the blue team’s right-facing frames.',
      )
    if (a.definition === 0xeaec)
      note(
        a,
        'Embedded art',
        '42 movement records select 36 poses. Each preview frame shows the start of one step, with the original duration and velocity listed below.',
      )
    if (a.definition === 0xfa5e)
      note(
        a,
        'Embedded art',
        'Seven sprite layouts select all 52 tiles of the title overlay, including a second sprite for the first two poses.',
      )
  }
  note(
    graphic(0xface),
    'Embedded art',
    'The title routine at $00FA42 pairs each of the seven backgrounds with its matching sprite overlay. Previewed in directory order.',
  )
  note(
    graphic(0x2d92),
    'Embedded art',
    'Two packed tiles copied from the program area by the HUD routine at $00256C.',
  )
  for (const a of data.Instruments.filter((a) => a.kind === 'Cue' && !a.silent && !a.commands.length))
    note(
      a,
      'Unmatched cues',
      'No decoded cue event selects this entry in either bank. It remains playable through the secondary table.',
    )
  // Observations specific to CRC F015C2AD. test/sweep.c and
  // audio/verify-sweep.mjs independently check every pattern and copy.
  const unplayed = [
    0xe052e, 0xe0553, 0xe05db, 0xe05e6, 0xe0633, 0xe064a, 0xe0662, 0xe0879, 0xe0b78, 0xe0b81, 0xebb14,
    0xec812,
  ]
  for (const a of data.Envelopes.filter((a) => !a.copyOf && !a.driver)) {
    a.absentInSweep = unplayed.includes(a.offset) || a.noMatch
    if (!a.absentInSweep || a.noMatch || a.trace) continue
    note(
      a,
      'Trace candidates',
      'The playback sweep did not read the start of this curve or a matching copy. ' +
        (a.offset < 0xe0800
          ? 'The references come from secondary channel programs.'
          : 'A release command sets the pointer, but selecting the curve depends on note timing.'),
    )
  }
  for (const a of data.Envelopes.filter((a) => a.noMatch && !a.copyOf))
    note(
      a,
      'Unmatched curves',
      'No decoded curve command selects this pattern or a matching copy. Its shape is inferred from neighboring records.',
    )
  note(
    graphic(0x1680),
    'Recovered',
    'The routine at $001552 draws this screen and updates the hexadecimal digits at $001608. No path from a cartridge vector was found. The selectors below use the original bank and code tables.',
  )
  note(
    graphic(0x2b752),
    'Recovered',
    'The password layouts use character codes $1C and $1D. The last four font tiles form the left and right arrows.',
  )
  for (const p of [0x30f06, 0x30f4c])
    note(graphic(p), 'Recovered', 'One of two 7 × 5 insets selected by the menu routine at $000770.')
  note(
    graphic(0x2b7b6),
    'Recovered',
    'All 112 tiles, including the alternate two-player controls loaded from $02C1B6.',
  )
  note(
    graphic(0x34484),
    'Variants',
    'These 32 bytes exactly match the two-player tile at $006A64. The routine at $0061AE copies that earlier tile 20 times. This copy is past the 31 tiles loaded at $005FE0.',
  )
  note(
    data.Sprites.find((a) => a.offset === 0x340a4),
    'Recovered',
    'The game selects two cursor shapes at $0029A4. This preview cycles between them.',
  )
  note(
    data.Sprites.find((a) => a.definition === 0x63f6),
    'Recovered',
    'Five 3 × 4 sprites form the center divider in two-player mode.',
  )
  for (const a of data.Sprites) {
    if (a.offset === 0x9fd12)
      note(
        a,
        'Variants',
        'All 896 bytes match the first seven green flag frames at $0A0092. None of the object definitions points here.',
      )
    if (a.definition === 0x148c)
      note(a, 'Variants', 'The second menu figure reverses and mirrors the walking sequence.')
    if (a.definition === 0x29294)
      note(
        a,
        'Variants',
        'The alternate mapping uses absolute tile IDs. All 12 rendered frames match Intro 01.',
      )
    if (a.definition === 0xabc || a.definition === 0xadc)
      note(
        a,
        'Variants',
        'The frame counter wraps at 15. This sixteenth pointer sits immediately beyond the normal cycle.',
      )
    if (a.offset === 0xabad2)
      note(a, 'Variants', 'All 30 tiles per frame. The two object mappings cover at most 28 of them.')
  }
  for (const a of data.Levels.filter((a) => a.group === 'Test'))
    note(
      a,
      'Test maps',
      'This record sits between the first two rating tables and has no ordinary music assignment.',
    )
  const placed = new Map()
  for (const l of data.Levels)
    for (const { asset } of [...l.props, ...l.parts]) {
      if (!placed.has(asset)) placed.set(asset, new Set())
      placed.get(asset).add(l)
    }
  for (const a of [...data.Objects, ...data.Terrain]) {
    a.levels = [...(placed.get(a) || [])]
    if (a.levels.length) continue
    const shared = data.Objects.find((o) => o.offset === a.offset && placed.has(o))
    let why = 'No placement in any of the 158 layouts, including the test maps.'
    if (shared) why += ' The same art is used by ' + shared.group + ' • ' + shared.name + '.'
    if (a.damaged)
      why +=
        a.offset === 0xbdf32
          ? ' The last pair points outside its 18-tile frame. This reconstruction uses tiles 16 and 17 in place of 22 and 23.'
          : ' The mapping ends in $01F4 $1770, outside the strip. This preview uses the 2 × 2 arrangement from the other themes.'
    note(a, 'No placements', why)
  }
  for (const a of data.Music.filter((a) => !a.original && !a.links.length)) {
    const use = {
      21: 'The intro requests this bank and code at $00E684.',
      24: 'The credits request this bank and code at $010D28.',
    }
    note(
      a,
      'Other music',
      'No level assignment. ' +
        (use[a.index] || 'Use elsewhere in the program remains unconfirmed.') +
        (a.index === 24
          ? ''
          : ' The driver also reads cue 81 at ' +
            (a.index === 21 ? '$0EB003' : '$0EB26F') +
            '. This exceeds the 41-entry table. At $0E81C0, voice bytes lead to Z80 code at $0E11, which the driver reads as a header.'),
    )
  }
  for (const a of data.Instruments.filter((a) => a.kind === 'Unlisted')) {
    note(
      a,
      'Unlisted cues',
      'Neither sound table selects this header. ' +
        (a.silent
          ? 'Its channel immediately ends.'
          : 'The original driver produces audio when directed to this header.') +
        (a.refs.length ? '' : ' No direct pointer to it was found in the bank.'),
    )
  }
  const voices = data.Instruments.filter((a) => a.kind === 'Voice')
  for (const a of voices.filter((a) => !a.copyOf)) {
    const matches = voices.filter((v) => (v.copyOf || v) === a)
    const direct = matches.some((v) => v.refs.length)
    a.absentInSweep = !direct || [0xe0190, 0xe0262, 0xe0280].includes(a.offset)
    if (direct && a.absentInSweep)
      note(
        a,
        'Trace candidates',
        'A secondary channel program points to this voice. The playback sweep did not read the start of this patch or any identical copy.',
      )
    if (!direct)
      note(
        a,
        'FM candidates',
        'No direct $E0 pointer match for any identical patch in either sound bank. Indirect selection remains possible.',
      )
  }
  return {
    ...coverage(b, data, streams, headers, sound),
    findings,
    headers,
    streams: [...streams.values()].sort((a, b) => a.start - b.start),
  }
}

export function inventory(rom) {
  const { totals, ranges, streams } = rom.audit
  const assets = rom.all.map((a) => ({
    id: a.id,
    name: a.name,
    category: a.category,
    group: a.group,
    offset: a.offset,
    definition: a.definition,
    length: a.length,
    tileOffset: a.tileOffset,
    frames: a.frames,
    tiles: a.tiles,
    width: a.width,
    height: a.height,
    finding: a.finding,
    evidence: a.evidence,
    levels: (a.levels || a.links)?.map((l) => l.id),
    map: a.address,
    mapEnd: a.mapEnd,
    bank: a.bank,
    code: a.code,
    codes: a.codes,
    kind: a.kind,
    copyOf: a.copyOf?.id,
    directMatches: a.refs,
    sample: a.sample,
    sampleBytes: a.size,
    channels: a.channels,
    steps: a.steps,
    stepStride: a.stepStride,
    commands: a.commands,
    pattern: a.pattern,
    loop: a.loop,
    forcedRelease: a.trace,
    releaseChannels: a.releaseChannels,
    driver: a.driver,
    original: a.original?.id,
    patch: a.patch,
    target: a.target,
    silent: a.silent,
    absentInSweep: a.absentInSweep,

    mirror: a.mirror ?? (a.kind === 'Cue' ? a.offset + 32768 : undefined),
  }))
  return {
    crc32: 'F015C2AD',
    bytes: rom.b.length,
    notes:
      'Offsets are decimal. Ends are exclusive. Indexed spans include containers. Absence of direct references does not prove non-use.',
    totals,
    ranges,
    streams,
    assets,
    detached: rom.audit.code.detached,
    bankEnds: rom.audit.bankEnds,
    bootCheck: rom.audit.bootCheck,
    playbackCheck: rom.audit.playbackCheck,
    execution: {
      reachable: rom.audit.code.reached.size,
      entryCheck: rom.audit.code.entryCheck,
      dispatch: rom.audit.code.dispatch,
      interruptWrites: rom.audit.code.writers,
      continuations: [...rom.audit.code.slots].map(([push, x]) => ({ push, ...x })),
      returns: [...rom.audit.code.returns].map(([pc, to]) => ({ pc, to: [...to] })),
      soundDispatch: rom.audit.sound.dispatch,
      sequenceReturns: [...rom.audit.sound.events.values()]
        .filter((e) => e.returns)
        .map((e) => ({ pc: e.start, to: e.returns })),
      interruptExits: [...rom.audit.code.exits],
    },
    issues: rom.audit.sound.issues,
  }
}
