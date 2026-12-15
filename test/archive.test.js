import { listing, dataFor } from '../src/listing.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inventory } from '../src/audit.js'
import { startSound } from '../src/sound.js'
import { archive, normalize } from '../src/rom.js'
const bytes = new Uint8Array(readFileSync('game/Lemmings (NA).md'))
const { data, all, audit, unpack } = archive(bytes)
test('raw, byte-swapped, headered and SMD interleaved data', () => {
  const input = new Uint8Array(512 + bytes.length)
  input.set(bytes, 512)
  assert.deepEqual(normalize(input), bytes)
  assert.deepEqual(normalize(bytes.map((v, i) => bytes[i ^ 1])), bytes)
  bytes.forEach((v, i) => (input[512 + (i & ~16383) + ((i >> 1) & 8191) + (i % 2 ? 0 : 8192)] = v))
  assert.deepEqual(normalize(input), bytes)
  const wrong = bytes.slice()
  wrong[0x29130] ^= 1
  assert.throws(() => normalize(wrong))
  assert.throws(() => normalize(new Uint8Array(512)))
})
test('level tables, special maps, sound and asset links', () => {
  const levels = data.Levels
  assert.equal(levels.length, 202)
  assert.equal(new Set(levels.map((a) => a.address)).size, 158)
  assert.equal(levels[0].name, 'Just dig !')
  assert.equal(levels[0].song, 4)
  assert.equal(levels[0].tools[7], 10)
  assert.equal(levels.filter((a) => a.unique).length, 5)
  assert.equal(levels.filter((a) => a.group === '2 Player').length, 20)
  assert.equal(levels.filter((a) => a.group === 'Test').length, 2)
  assert.equal(data.Demos.length, 8)
  for (const a of levels) {
    if (a.song) assert.ok(data.Music[a.song - 1].links.includes(a))
    for (const p of [...a.parts, ...a.props]) assert.ok(p.asset)
    const { pixels, width, height } = a.draw()
    assert.equal(width, 512)
    assert.equal(height, 160)
    assert.ok(pixels.some((v) => v))
  }
})
test('image buffers and ROM addresses are valid across every animation frame', () => {
  assert.equal(all.length, new Set(all.map((a) => a.id)).size)
  for (const a of all) {
    assert.ok(a.offset >= 0 && a.offset < bytes.length)
    if (!a.draw || a.category === 'Levels') continue
    let visible = false
    for (let n = 0; n < (a.frames || 1); n++) {
      const pic = a.draw(n)
      assert.equal(pic.pixels.length, a.width * a.height * 4)
      visible ||= pic.pixels.some((v) => v)
    }
    assert.ok(visible, a.name)
  }
})
test('Z80 and FM driver emits audio from all four banks', async () => {
  const p = (await WebAssembly.instantiate(readFileSync('src/player.wasm'))).instance.exports

  assert.equal(data.Music.length, 29)
  assert.equal(data.Sounds.length, 277)
  const aliases = data.Music.filter((a) => a.codes).flatMap((a) =>
    a.codes.filter((c) => c !== a.code).map((code) => ({ ...a, code })),
  )
  const cues = data.Instruments.filter((a) => a.kind !== 'Voice')
  const entries = process.env.ALL_AUDIO
    ? [...data.Music, ...data.Sounds, ...data.Instruments, ...data.Envelopes, ...aliases]
    : [
        data.Music[3],
        ...data.Music.slice(25),
        data.Envelopes[0],
        data.Music[12],
        data.Sounds[0],
        data.Sounds[14],
        data.Sounds[23],
        data.Instruments[0],
        cues[0],
        cues[14],
        ...cues.slice(-6),
      ]
  for (const a of entries) {
    startSound(p, bytes, a)
    let power = 0
    for (let i = 0; i < (a.original ? 50 : 6); i++) {
      const samples = new Float32Array(p.memory.buffer, p.render(4096), 8192)
      power += samples.reduce((sum, n) => sum + n * n, 0)
    }
    assert.ok(a.silent ? power < 0.0001 : power > 0.08, a.group + ' ' + a.name)
  }
})

test('byte audit partitions the cartridge and verifies FF runs', () => {
  let end = 0
  for (const r of audit.ranges) {
    assert.equal(r.start, end)
    assert.equal(r.size, r.end - r.start)
    if (r.kind === 'Fill') assert.ok(bytes.subarray(r.start, r.end).every((v) => v === 255))
    end = r.end
  }
  assert.equal(end, bytes.length)
  assert.equal(audit.totals['Bank tails'], 2)
  assert.equal(audit.totals.Unresolved ?? 0, 0)
  assert.equal(audit.findings.length, 134)
  const report = JSON.parse(JSON.stringify(inventory({ audit, all, b: bytes })))
  assert.equal(report.assets.length, all.length)
  assert.equal(report.assets.filter((a) => a.finding).length, 134)
  assert.equal(report.assets.filter((a) => a.codes).flatMap((a) => a.codes).length, 30)
  assert.equal(audit.streams.length, 43)
  for (const { start, count, end } of audit.streams) {
    assert.equal(unpack(start, count).end, end)
    assert.equal(
      audit.ranges.find((r) => r.start <= start && r.end > start).label,
      'Compressed graphics',
    )
  }
  assert.equal(unpack(0x2a7d4, 156).end, 0x2b795)
  assert.equal(unpack(0x353e2, 130).end, 0x35ddd)
  assert.equal(unpack(0x75cd6, 150).end, 0x76879)
  for (const a of data.Sounds.filter((a) => a.sample)) {
    const next = data.Sounds.find((n) => n.bank === a.bank && n.code === a.code + 1)
    assert.equal(a.sample + a.size, next ? next.offset : a.bank === 2 ? 0xf7c7a : 0xfebdd)
  }
})
test('unplaced assets, full map extents and recovered graphics', () => {
  const layouts = [...new Map(data.Levels.map((l) => [l.address, l])).values()].sort(
    (a, b) => a.address - b.address,
  )
  let end = 0x166a8
  for (const l of layouts) {
    assert.equal(l.address, end)
    end = l.mapEnd
  }
  assert.equal(end, 0x28d00)
  assert.equal(data.Objects.filter((a) => !a.levels.length).length, 9)
  assert.equal(data.Terrain.filter((a) => !a.levels.length).length, 26)
  assert.equal(data.Objects.filter((a) => a.damaged).length, 3)
  assert.equal(data.Graphics.filter((a) => a.template).length, 68)
  assert.ok(data.Text.some((t) => t.name === 'None rescued, the match is over.'))
  assert.deepEqual(bytes.slice(0x34484, 0x344a4), bytes.slice(0x6a64, 0x6a84))
  const flag = data.Sprites.find((a) => a.offset === 0x9fd12)
  assert.deepEqual(bytes.slice(flag.offset, 0xa0092), bytes.slice(0xa0092, 0xa0412))
  for (let i = 0; i < 7; i++) assert.deepEqual(flag.draw(i), flag.copyOf.draw(i))
  const alt = data.Sprites.find((a) => a.definition === 0x29294)
  for (let i = 0; i < 12; i++)
    assert.deepEqual(alt.draw(i), data.Sprites.find((a) => a.name === 'Intro 01').draw(i))
})
test('sequencer header sweep, instrument duplicates and silent commands', () => {
  const fm = data.Instruments.filter((a) => a.kind === 'Voice')
  assert.equal(fm.length, 209)
  assert.equal(fm.filter((a) => !a.copyOf).length, 47)
  assert.equal(fm.filter((a) => a.finding === 'FM candidates').length, 9)
  for (const a of fm.filter((a) => a.copyOf))
    assert.deepEqual(
      bytes.slice(a.offset, a.offset + 30),
      bytes.slice(a.copyOf.offset, a.copyOf.offset + 30),
    )
  assert.equal(audit.headers.length, 370)
  assert.equal(audit.headers.filter((h) => !h.listed).length, 9)
  assert.equal(data.Instruments.filter((a) => a.silent).length, 6)
  assert.deepEqual(
    data.Instruments.filter((a) => a.kind === 'Unlisted' && !a.silent).map((a) => a.offset),
    [0xe04ad, 0xe04b3, 0xe063c],
  )
  for (const a of all.filter((a) => a.bank < 2 && a.kind !== 'Voice' && !a.pattern))
    assert.ok(a.channels.length)
})
test('code boundaries, branches, embedded art and labels', () => {
  const { code, totals } = audit
  assert.equal(totals['68000 code'], 57610)
  assert.equal(totals['Embedded data'], 3502)
  assert.equal(code.lines.size, 16205)
  assert.equal(code.reached.size, 15671)
  assert.ok(!code.reached.has(0x1552))
  for (const i of code.lines.values()) {
    assert.ok(!(i.start % 2) && i.end > i.start)
    if (i.flow && i.flow !== 'return')
      for (const q of code.indirect.get(i.start) || [i.target]) assert.ok(code.lines.has(q))
  }
  assert.equal(
    data.Text.filter((a) => a.encoded)
      .map((a) => a.name)
      .join(' '),
    'WALKER BOMBER CLIMBER DIGGER BUILDER BLOCKER BASHER FLOATER MINER FALLER ATHLETE',
  )
  assert.equal(data.Sprites.filter((a) => a.group === 'Terrain masks').length, 7)
  assert.deepEqual(
    data.Sprites.filter((a) => a.steps && !a.stepStride).map((a) => a.steps.length),
    [104, 42],
  )
})
test('sound bank control flow, skipped commands and curves', () => {
  const { sound, totals } = audit
  assert.equal(totals.Sequence, 26258)
  assert.equal(totals.Curves, 2069)
  assert.equal(sound.events.size, 15572)
  const skipped = [...sound.events.values()].filter((e) => e.dormant)
  assert.equal(skipped.length, 86)
  assert.equal(
    skipped.reduce((s, e) => s + e.end - e.start, 0),
    114,
  )
  for (const a of data.Music.slice(25)) {
    assert.equal(a.original.alternate, a)
    assert.equal(
      skipped
        .filter((e) => e.start >= a.offset && e.end <= a.offset + a.length)
        .reduce((s, e) => s + e.end - e.start, 0),
      a.length,
    )
  }
  assert.equal(sound.tails.length, 6)
  assert.equal(sound.curves.size, 216)
  assert.equal(data.Envelopes.filter((a) => !a.copyOf).length, 39)
  assert.equal(data.Envelopes.filter((a) => a.noMatch && !a.copyOf).length, 3)
  assert.equal(data.Instruments.filter((a) => a.finding === 'Unmatched cues').length, 20)
  assert.deepEqual(
    sound.issues.map((i) => i.start),
    [0xeb003, 0xeb26f],
  )
})
test('disassembly covers exactly the two requested regions with no overlaps', () => {
  const rom = { audit, b: bytes }
  const { records } = dataFor(rom)
  const expected = new Uint8Array(bytes.length)
  for (const r of audit.ranges)
    if (['68000 code', 'Embedded data', 'Sequence', 'Curves'].includes(r.kind))
      expected.fill(1, r.start, r.end)
  assert.equal(
    expected.reduce((s, n) => s + n, 0),
    89439,
  )
  for (const r of records.values()) {
    assert.equal(r.raw.split(' ').length, r.end - r.start)
    for (let p = r.start; p < r.end; p++) assert.equal(expected[p]--, 1)
  }
  assert.ok(expected.every((n) => n === 0))
  const text = listing(rom)
  assert.match(text, /Z80 +LDIR/)
  assert.match(text, /Skipped/)
  assert.ok(!text.includes('undefined'))
})

test('all register transfers, pushed returns and isolated code have evidence', () => {
  const { code } = audit
  assert.equal(code.dispatch.length, 30)
  assert.equal(code.dispatch.flatMap((d) => d.targets).length, 251)
  assert.equal(code.writers.length, 7)
  assert.deepEqual(
    [...code.slots.keys()].sort((a, b) => a - b),
    [0x29fc, 0x3458, 0x10016, 0x10614],
  )
  assert.equal(code.slots.get(0x3458).target, 0x3494)
  assert.ok(code.returns.get(0x40fe).has(0x3494))
  assert.deepEqual([...code.returns.get(0x1015c)].filter((p) => p >= 65536).sort(), [0x1002e, 0x1063e])
  assert.equal(code.exits.size, 5)
  assert.equal(code.detached.length, 24)
  assert.ok(code.detached.every((r) => r.label))
  assert.ok([0x3494, 0x3580, 0x4100, 0x420a].every((p) => code.reached.has(p)))
  assert.equal(code.lines.size - code.reached.size, 534)
  const testPage = data.Graphics.find((a) => a.offset === 0x1680)
  assert.notDeepEqual(testPage.draw(0, { bank: 0, code: 0 }), testPage.draw(0, { bank: 1, code: 0x8e }))
})
test('disabled release programs match the native Z80 state on every forced tick', () => {
  const releases = data.Envelopes.filter((a) => a.trace)
  assert.deepEqual(
    releases.map((a) => a.offset),
    [0xebb14, 0xec812],
  )
  for (const [i, a] of releases.entries()) {
    assert.deepEqual(
      a.releaseChannels.map((c) => c.id),
      [3, 4],
    )
    assert.equal(a.trace.hash, [0xfc584f7d, 0x21e78dc3][i])
    assert.equal(a.trace.ticks, [28426, 16294][i])
    assert.equal(a.trace.steps[2].tick, 257)
    assert.equal(a.trace.steps[3].duration, [250, 256][i])
    assert.equal(a.trace.steps[3].next, a.offset + 6)
    assert.equal(a.trace.loop, [0xebfc1, 0x12ece][i])
  }
  assert.equal(data.Envelopes.find((a) => a.driver).loop, 0x12ece)
})
test('Z80 command tables and saved sequence returns', () => {
  const { dispatch, events } = audit.sound
  assert.equal(dispatch.length, 80)
  for (const d of dispatch) {
    assert.equal(bytes[d.jump], 0xe9)
    assert.equal(d.target, 0x12b9c + bytes[d.entry] + 256 * bytes[d.entry + 1])
    assert.ok(d.target >= 0x12b9c && d.target < 0x12b9c + 0x121d)
  }
  const returns = [...events.values()].filter((e) => e.returns)
  assert.equal(returns.length, 165)
  assert.equal(returns.flatMap((e) => e.returns).length, 562)
  assert.equal(returns.filter((e) => e.returns.includes(e.end)).length, 7)
  const { records } = dataFor({ audit, b: bytes })
  for (const e of returns) {
    assert.equal(bytes[e.start], 0xf0)
    assert.deepEqual(records.get(e.start).refs, e.returns)
    for (const t of e.returns) {
      assert.ok(events.has(t))
      assert.ok(t === e.end || events.get(t - 3)?.name === 'Call')
    }
  }
})
test('sound bank ends and cold boot checksum', () => {
  const { bankEnds: ends, bootCheck: boot } = audit
  assert.deepEqual(
    ends.map((t) => t.end),
    [0xe4664, 0xed8d1, 0xf7c7a, 0xfebdd],
  )
  assert.deepEqual(
    ends.map((t) => t.padding),
    [0, 1, 0, 1],
  )
  for (const t of ends) {
    assert.equal(t.fill % 2, 0)
    assert.equal(bytes[t.fill], 255)
    if (t.jump) {
      assert.equal(bytes[t.jump], 0xf2)
      assert.equal(t.end, t.jump + 3)
      assert.equal(audit.sound.events.get(t.jump).target, t.target)
    } else assert.equal(t.sample + t.size, t.end)
  }
  assert.equal(ends[1].target, 0xed0a5)
  assert.equal(ends[3].size, 7632)
  assert.equal(boot.words, 524032)
  assert.equal(audit.code.lines.get(boot.read).args, '(A0)+, D0')
  assert.equal(audit.code.lines.get(boot.compare).target, 0x18e)
  const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert.equal(words.getUint32(0x1a4) + 1, boot.end)
  let sum = 0
  for (let p = boot.start; p < boot.end; p += 2) sum = (sum + words.getUint16(p)) & 65535
  assert.equal(sum, boot.expected)
  for (const { end } of ends.filter((t) => t.padding)) {
    assert.equal(bytes[end], 0)
    assert.equal((sum + 1) & 65535, 0x1de5)
    assert.ok(!audit.sound.events.has(end))
    assert.ok(
      ![...audit.sound.events.values()].some((e) => e.target === end || e.returns?.includes(end)),
    )
  }
})
test('outside ranges have no entry even with all call continuations', () => {
  const { code } = audit
  assert.equal(code.entryCheck.reachable, 15671)
  assert.equal(code.entryCheck.detachedBytes, 1812)
  assert.equal(
    code.detached.reduce((n, r) => n + r.instructions, 0),
    534,
  )
  assert.equal(code.detached.filter((r) => r.barrier === 'RTS').length, 13)
  assert.equal(code.detached.filter((r) => r.barrier === 'Data').length, 3)
  for (const r of code.detached) {
    if (r.predecessor !== undefined) assert.equal(code.lines.get(r.predecessor).end, r.start)
    for (let p = r.start; p < r.end; p = code.lines.get(p).end) assert.ok(!code.reached.has(p))
  }
  const report = inventory({ audit, all, b: bytes })
  assert.equal(report.playbackCheck.frames, 120200)
  assert.equal(report.execution.entryCheck.detachedBytes, 1812)
})
