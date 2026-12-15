import fs from 'node:fs'
import assert from 'node:assert/strict'
import { archive } from '../src/rom.js'
const { data, audit } = archive(fs.readFileSync(process.argv[2]))
const hits = fs.readFileSync(0)
assert.equal(hits.length, 65536)
const read = (p) => hits[p - 0xe0000] === 1
assert.ok(read(0xed8ce) && read(0xed8cf) && read(0xed8d0) && !read(0xed8d1))
const ev = [...audit.sound.events.values()]
assert.equal(ev.filter((e) => read(e.start)).length, 15154)
for (const e of ev.filter((e) => e.dormant)) for (let i = e.start; i < e.end; i++) assert.ok(!read(i))
for (const a of [...data.Music.slice(0, 25), ...data.Sounds.filter((a) => a.channels)]) {
  for (const c of a.channels) assert.ok(c.events.every(read), a.name)
}
for (const a of data.Instruments.filter((a) => a.kind === 'Cue')) {
  assert.equal(read(a.offset) || read(a.offset + 32768), !!a.commands.length)
}
for (const records of [
  data.Envelopes.filter((a) => !a.driver),
  data.Instruments.filter((a) => a.kind === 'Voice'),
]) {
  const seen = new Set(records.filter((a) => read(a.offset)).map((a) => a.copyOf || a))
  for (const a of records.filter((a) => !a.copyOf)) assert.equal(seen.has(a), !a.absentInSweep, a.name)
  console.log(records[0].category, seen.size, 'distinct patterns with observed start reads')
}
console.log('Verified', ev.filter((e) => read(e.start)).length, 'event starts and all primary paths')
if (process.argv[3]) {
  const edges = new Set(ev.flatMap((e) => (e.returns || []).map((t) => [e.start, t].join(' '))))
  const observed = new Set(
    fs
      .readFileSync(process.argv[3], 'utf8')
      .trim()
      .split('\n')
      .map((line) =>
        line
          .split(' ')
          .map((x) => parseInt(x, 16))
          .join(' '),
      ),
  )
  const hex = (key) =>
    key
      .split(' ')
      .map((x) => Number(x).toString(16))
      .join(' → ')
  const missing = [...edges].filter((k) => !observed.has(k))
  const extra = [...observed].filter((k) => !edges.has(k))
  console.log(
    'Predicted',
    edges.size,
    'observed',
    observed.size,
    'missing',
    missing.length,
    'extra',
    extra.length,
  )
  assert.deepEqual(extra.map(hex), [])
  assert.deepEqual(missing.map(hex), [])
}
