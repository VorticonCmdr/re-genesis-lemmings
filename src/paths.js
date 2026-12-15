// Return-sensitive control flow. Summarize each pushed program counter once,
// propagating a newly discovered exit to every calling context. This also
// handles shared routines, tail branches, and nested synthetic return PCs.
export function paths(lines, indirect, vectors) {
  const reached = new Set(),
    returns = new Map(),
    slots = new Map()
  const pending = [],
    frames = new Map(),
    roots = new Set(),
    exits = new Set()
  function frame(site, continuation) {
    const f = { site, continuation, seen: new Set(), parents: new Set(), exits: new Map() }
    frames.set(site, f)
    return f
  }
  const root = frame(-1)
  for (const p of vectors) pending.push([root, p])
  const resume = (parent, pc) => pending.push([parent, pc])
  while (pending.length) {
    const [context, p] = pending.pop()
    if (context.seen.has(p)) continue
    context.seen.add(p)
    const i = lines.get(p)
    if (!i) throw Error('Missing 68000 target ' + p.toString(16))
    reached.add(p)
    const push = i.name === 'PEA.L'
    if (push || i.flow === 'call') {
      const f = frames.get(p) || frame(p, push ? i.target : i.end)
      if (!f.parents.has(context)) {
        f.parents.add(context)
        for (const target of f.exits.values()) resume(context, target)
      }
      resume(f, push ? i.end : i.target)
    } else if (i.name === 'RTS' || (i.name === 'ADDQ.L' && i.args === '#4, A7')) {
      if (context === root) {
        roots.add(p)
        continue
      }
      const target = i.name === 'RTS' ? context.continuation : i.end
      context.exits.set(p, target)
      if (!returns.has(p)) returns.set(p, new Set())
      returns.get(p).add(target)
      for (const parent of context.parents) resume(parent, target)
    } else if (i.name === 'RTE') exits.add(p)
    else {
      if (i.flow) for (const q of indirect.get(p) ?? [i.target]) resume(context, q)
      if (i.flow !== 'jump') resume(context, i.end)
    }
  }
  for (const [p, f] of frames)
    if (p >= 0 && lines.get(p).name === 'PEA.L')
      slots.set(p, { target: f.continuation, from: [...f.exits.keys()] })
  if (roots.size) throw Error('Unmatched 68000 return')
  return { reached, returns, slots, exits }
}

// Resolve interrupt vectors from their actual writes instead of seeding
// destinations by hand. All writes here have LEA <target>,A0 [NOP] MOVE.L.
export function resolveInterrupts(lines, indirect) {
  const instructions = [...lines.values()]
  const writers = []
  for (const jump of [0x1730, 0x29de]) {
    const ram = lines.get(jump - 6).target
    const targets = new Set()
    instructions.forEach((op, k) => {
      if (op.name !== 'MOVE.L' || op.target !== ram || !op.args.startsWith('A0,')) return
      const load = instructions[k - (instructions[k - 1].name === 'NOP' ? 2 : 1)]
      if (load.name !== 'LEA.L' || !load.args.endsWith(', A0') || !lines.has(load.target))
        throw Error('Unknown handler assignment')
      writers.push({ jump, ram, load: load.start, store: op.start, target: load.target })
      targets.add(load.target)
    })
    if (!targets.size) throw Error('Missing interrupt handlers')
    indirect.set(jump, [...targets])
  }
  return writers
}

export const outsideNotes = new Map([
  [0x137a, 'Expansion port probe. A matching $4D byte sets the menu flag checked at $0602.'],
  [0x1552, 'Sound test. Draws the page at $1680, reads the controller and queues audio requests.'],
  [
    0x1c8a,
    'Clears 80 sprite entries while preserving their links. The second entry at $1CB0 copies 64 caller-supplied colors.',
  ],
  [0x1d2e, 'Four palette clear entry points for RAM starting at $FFFA80.'],
  [0x1d60, 'Two more palette clear entry points at $FFFB00 and $FFFB20.'],
  [0x2b58, 'Read controller two and select its input state.'],
  [0x4590, 'Clamps horizontal scroll to 0–271 and adjusts the cursor.'],
  [
    0x492c,
    'Map click and scroll helper. The clamp to 272 makes the second subtraction at $4996 unreachable from the entry.',
  ],
  [0x6b52, 'Construct a VRAM read address from D0.'],
  [0x6bd8, 'Two zero-fill video DMA routines.'],
  [0x6d0a, 'Draw a one-bit mask in two colors or expand a sparse tile stream from a caller pointer.'],
  [
    0x6e08,
    'Draw a decimal number, expand a reversed tile map or fill a rectangle. All sources are caller supplied.',
  ],
  [0x7492, 'Isolated return after the tile update routine.'],
  [
    0x8b44,
    'Requests effect 5. The same request occurs at $8882. Both the synthesized and sampled versions are indexed.',
  ],
  [0xde50, 'Password loop fragment. Continues validation or advances the candidate index.'],
  [0x1055e, 'Checks intro actor Y against 180, resets movement and selects existing pose state 1.'],
  [0x10962, 'Isolated return after the intro pose dispatch.'],
  [0x124b0, 'Four single-byte writes to the Z80 request buffers. The caller supplies the sound code.'],
])

// A second, deliberately less restrictive proof. Start at every vector,
// including traps, and allow every call to return immediately. Compute
// successors from the instruction words without consulting flow flags,
// the return summaries or the first traversal's reachability decisions.
// Shared assumptions: instruction boundaries, valid dispatch slots,
// handler assignments, and intact call and exception frames.
export function checkEntries(view, lines, indirect, reached, detached) {
  const todo = Array.from({ length: 63 }, (_, i) => view.getUint32(4 * i + 4))
  const seen = new Set()
  const relative = (p) => p + 2 + view.getInt16(p + 2)
  while (todo.length) {
    const p = todo.pop()
    if (seen.has(p)) continue
    const i = lines.get(p)
    if (!i) throw Error('Entry outside decoded code at ' + p.toString(16))
    seen.add(p)
    const op = view.getUint16(p)
    if (op === 0x4e75 || op === 0x4e73) continue // RTS / RTE
    if ((op & 0xf000) === 0x6000) {
      // BRA, BSR, Bcc. Always consider the continuation of BSR.
      todo.push(op & 255 ? p + 2 + view.getInt8(p + 1) : relative(p))
      if ((op & 0xff00) === 0x6000) continue
    } else if ((op & 0xf0f8) === 0x50c8 || op === 0x487a || op === 0x4eba) {
      todo.push(relative(p)) // DBcc, PEA or JSR relative to PC
    } else if (op === 0x4eb9 || op === 0x4ef9) {
      todo.push(view.getUint32(p + 2))
      if (op === 0x4ef9) continue
    } else if (op === 0x4ed0 || op === 0x4efb) {
      todo.push(...indirect.get(p))
      continue
    } else if ((op & 0xff80) === 0x4e80 || i.flow) throw Error('Unhandled transfer at ' + p.toString(16))
    todo.push(i.end)
  }
  if (seen.size !== reached.size || [...seen].some((p) => !reached.has(p)))
    throw Error('Control flow checks disagree')
  const before = new Map([...lines.values()].map((i) => [i.end, i]))
  for (const r of detached) {
    const prev = before.get(r.start)
    if (prev && !['jump', 'return'].includes(prev.flow)) throw Error('Unexpected fallthrough')
    r.predecessor = prev?.start
    r.barrier = prev ? prev.name : 'Data'
    r.instructions = 0
    for (let p = r.start; p < r.end; p = lines.get(p).end) r.instructions++
  }
  return {
    vectors: 63,
    reachable: seen.size,
    detachedBytes: detached.reduce((n, r) => n + r.end - r.start, 0),
    assumptions:
      'Decoded instruction boundaries, in-range table selections, known interrupt assignments and intact return addresses.',
  }
}
