import { tables } from './tables.js'
// One source for the live inspector and the downloadable text listing.
const hex = (n, len = 6) => n.toString(16).toUpperCase().padStart(len, '0')
const address = (n) => '$' + hex(n)
export function records({ b, audit }) {
  const { code, sound } = audit
  const records = new Map(),
    incoming = new Map()
  function add(i, label, operands = '', targets = [], flag = '') {
    const raw = [...b.subarray(i.start, i.end)].map((v) => hex(v, 2)).join(' ')
    const refs = targets.filter((t) => Number.isInteger(t) && t >= 0 && t < b.length)
    records.set(i.start, { start: i.start, end: i.end, label, raw, operands, refs, flag })
    for (const t of new Set(refs)) {
      if (!incoming.has(t)) incoming.set(t, [])
      incoming.get(t).push(i.start)
    }
  }
  for (const i of code.lines.values())
    add(
      i,
      i.name,
      i.args,
      code.indirect.get(i.start) ||
        (code.returns.has(i.start) ? [...code.returns.get(i.start)] : [i.target]),
      !code.reached.has(i.start)
        ? 'Outside vector graph'
        : code.slots.has(i.start)
          ? 'Push return'
          : code.exits.has(i.start)
            ? 'Interrupt exit'
            : code.returns.has(i.start) && i.name !== 'RTS'
              ? 'Discard return'
              : '',
    )
  tables(b, code, add)
  for (const e of sound.events.values()) {
    const operand = Number.isInteger(e.target)
      ? address(e.target)
      : [...b.subarray(e.start + 1, e.end)].map((n) => '$' + hex(n, 2)).join(' ')
    add(
      e,
      e.name,
      [operand, e.detail].filter(Boolean).join(' · '),
      e.returns || [e.target],
      e.dormant ? 'Skipped' : '',
    )
  }
  for (const c of sound.curves.values()) {
    const steps = c.pattern.map((s) => s.value + (s.ticks === 1 ? '' : '×' + s.ticks))
    if (c.loop !== undefined) steps.push('loop ' + address(c.loop))
    add(
      c,
      c.pitch ? 'Pitch' : 'Volume',
      steps.join(' '),
      [c.loop],
      c.trace ? 'Forced only · final count from next record' : !c.refs.length ? 'No match' : '',
    )
  }
  for (const p of sound.tails) add({ start: p, end: p + 1 }, 'Extra end')
  return { records, incoming }
}
export function listing(rom) {
  const { records } = rom.listing || dataFor(rom)
  const { code, sound } = rom.audit
  const labels = new Map(code.blocks.map((t) => [t.start, t.label]))
  const out = [
    'LEMMINGS   GM T-15063 -00   CRC32 F015C2AD',
    '68000 program and embedded tables / Z80 channel programs and curves',
    'Normalized ROM addresses. Outside vector graph and skipped refer to paths from known entry points.',
    'Only the two formerly mixed regions appear below. See inventory JSON for other data and header paths.',
    '',
    ...code.detached.map((t) => address(t.start) + ' – ' + address(t.end - 1) + '  ' + t.label),
    ...[...code.slots].map(
      ([site, v]) =>
        address(site) + '  push ' + address(v.target) + ' for ' + v.from.map(address).join(' '),
    ),
    ...code.writers.map(
      (w) =>
        address(w.store) +
        '  store ' +
        address(w.target) +
        ' in ' +
        address(w.ram) +
        ' for ' +
        address(w.jump),
    ),
    ...[...sound.curves.values()]
      .filter((c) => c.trace)
      .map(
        (c) =>
          address(c.start) +
          '  release disabled · forced jumps ' +
          c.trace.jumps.map((j) => address(j.source) + ' → ' + address(j.target)).join(', '),
      ),
    ...sound.issues.map((i) => address(i.start) + '  ' + i.label),
    '',
  ]
  for (const i of [...records.values()].sort((a, b) => a.start - b.start)) {
    if (labels.has(i.start)) out.push('', '## ' + labels.get(i.start))
    out.push(
      [
        address(i.start),
        i.raw.padEnd(30),
        i.label.padEnd(12),
        i.operands,
        i.flag ? '[' + i.flag + ']' : '',
        code.indirect.has(i.start) || code.returns.has(i.start) || sound.events.get(i.start)?.returns
          ? ' -> ' + i.refs.map((n) => address(n)).join(' ')
          : '',
      ]
        .join('  ')
        .trimEnd(),
    )
  }
  return out.join('\n') + '\n'
}
export function dataFor(rom) {
  return (rom.listing ??= records(rom))
}
