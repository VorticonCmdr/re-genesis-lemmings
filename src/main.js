import files from './cartridges.js'
import { listing, dataFor } from './listing.js'
import '@fontsource-variable/inter/index.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import { archive, pad, hex, skills, seq, styles, ratings } from './rom'
import { inventory } from './audit.js'
import { canvasOf, panorama } from './scene'
import {
  Map as MapIcon,
  PersonStanding,
  Box,
  Mountain,
  Images,
  Palette,
  Music2,
  AudioLines,
  Piano,
  ScanSearch,
  Text as TextIcon,
  Microchip,
  Star,
  Search,
  FolderOpen,
  Menu,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  ArrowDownWideNarrow,
  HardDrive,
  Gamepad2,
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Download,
  ZoomIn,
  ZoomOut,
  Grid2x2,
  Maximize,
  Minimize,
  Copy,
  SkipBack,
  SkipForward,
  RotateCcw,
  Layers,
  ArrowRight,
  Monitor,
  createElement,
} from 'lucide'
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)]
const icon = (ic, n = 18) =>
  createElement(ic, { width: n, height: n, 'stroke-width': 1.8, 'aria-hidden': 'true' }).outerHTML
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  )
const button = (ic, text, action, cl = '') =>
  `<button class="icon ${cl}" data-action="${action}" title="${text}" aria-label="${text}">${icon(ic)}</button>`
const labels = {
  Sounds: 'Sound effects',
  Text: 'Game text',
  Demos: 'Demo inputs',
  ROM: 'ROM browser',
  Favorites: 'Favorites',
  Search: 'Search results',
}
const icons = {
  Levels: MapIcon,
  Sprites: PersonStanding,
  Objects: Box,
  Terrain: Mountain,
  Graphics: Images,
  Palettes: Palette,
  Music: Music2,
  Sounds: AudioLines,
  Instruments: Piano,
  Envelopes: AudioLines,
  Findings: ScanSearch,
  Text: TextIcon,
  Demos: Gamepad2,
  ROM: Microchip,
  Favorites: Star,
  Search,
}
const groups = [
  ['Library', 'Levels', 'Sprites', 'Objects', 'Terrain', 'Graphics', 'Palettes'],
  ['Audio', 'Music', 'Sounds', 'Instruments', 'Envelopes'],
  ['Data', 'Findings', 'Text', 'Demos', 'ROM'],
  ['Collection', 'Favorites'],
]
const info = {
  Levels: '180 single-player · 20 two-player · 2 test maps',
  Sprites: 'Character animations and individual frames',
  Objects: 'Entrances, exits, traps and scenery',
  Terrain: 'Landscape pieces across five styles',
  Graphics: 'Screens, tile sheets and interface art',
  Palettes: 'Original Mega Drive color tables',
  Music: '25 original tracks · 4 reconstructed channel paths',
  Envelopes: 'Volume and pitch curves · 39 distinct patterns',
  Sounds: 'Sampled sounds and synthesized effects by bank',
  Findings: 'Recovered art, test maps and possible unused assets',
  Instruments: '47 distinct FM patches · 209 records · 41 commands · 6 unlisted',
  Text: 'Original strings and level titles',
  Demos: 'Controller recordings from the attract mode',
  ROM: 'Inspect cartridge bytes, tiles and addresses',
  Favorites: 'Saved on this device',
  Search: 'Across the cartridge',
}
let rom,
  filename,
  category = 'Levels',
  group = '',
  style = '',
  order = '',
  query = '',
  matches = [],
  list = false,
  selected = null,
  animTimer,
  timeout
const dialog = $('#detail'),
  items = $('#items'),
  main = $('main'),
  search = $('#search')
let favorites = new Set()
try {
  favorites = new Set(JSON.parse(localStorage.lemStars || '[]'))
} catch {}
let trail = []
const get = (id) => rom?.all.find((a) => a.id === id)
const label = (c) => labels[c] || c
const color = (c) => '#' + c.map((n) => hex(n, 2)).join('')
const audio = (a) => a && a.bank !== undefined && !a.silent
const command = (a) =>
  a.kind && a.kind !== 'Cue' ? 'Bank ' + a.bank : (a.kind ? 'Cue' : 'Code') + ' $' + hex(a.code, 2)
const audioDescription = (a) =>
  a.original
    ? 'Solo reconstruction'
    : a.pattern
      ? a.commands.length
        ? a.commands.length + ' references'
        : 'No direct match'
      : a.kind === 'Voice'
        ? a.copyOf
          ? 'Copy of ' + a.copyOf.name
          : 'FM · Algorithm ' + a.algorithm
        : a.kind === 'Unlisted'
          ? 'Outside tables'
          : a.kind
            ? 'Secondary table'
            : a.links[0]
              ? esc(a.links[0].name) + (a.links.length > 1 ? ' +' + (a.links.length - 1) : '')
              : a.bank > 1
                ? 'PCM'
                : 'FM / PSG'
const dims = (a) => a.width + ' × ' + a.height
const tag = (a) => (a.category === 'Levels' ? a.group + ' ' + pad(a.no) : a.group)
const star = (a) =>
  button(
    Star,
    favorites.has(a.id) ? 'Remove from favorites' : 'Add to favorites',
    'star',
    favorites.has(a.id) ? 'star active' : 'star',
  )

function notice(msg) {
  const el = $('#notice')
  if (el.parentNode !== (dialog.open ? dialog : document.body))
    (dialog.open ? dialog : document.body).append(el)
  el.textContent = msg
  el.classList.add('show')
  clearTimeout(timeout)
  timeout = setTimeout(() => el.classList.remove('show'), 3800)
}
function nav() {
  $('nav').innerHTML = groups
    .map(
      ([name, ...cats]) =>
        `<section><h2>${name}</h2>${cats.map((cat) => `<button data-cat="${cat}" aria-current="${cat === category && !query ? 'page' : 'false'}">${icon(icons[cat], 19)}${label(cat)}<span>${cat === 'Favorites' ? favorites.size : cat === 'Findings' ? rom.audit.findings.length : rom.data[cat].length}</span></button>`).join('')}</section>`,
    )
    .join('')
}
function change(cat, filter = '') {
  document.body.classList.remove('menu')
  category = cat
  const hash = cat === 'Levels' ? '' : '#' + cat.toLowerCase()
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash)
  group = filter
  order = style = query = search.value = ''
  list = false
  render()
}
function favorite(id) {
  if (favorites.has(id)) favorites.delete(id)
  else favorites.add(id)
  try {
    localStorage.lemStars = JSON.stringify([...favorites])
  } catch {}
  nav()
  if (category === 'Favorites' && !query) {
    if (!favorites.size) group = ''
    render(true)
  }
  for (const s of $$('[data-id="' + id + '"] .star')) s.outerHTML = star(get(id))
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const el = e.target
      if (e.isIntersecting && el.isConnected) {
        const a = get(el.dataset.pic)
        canvasOf(a.draw(el.dataset.frame ? +el.dataset.frame : 0), el)
        observer.unobserve(el)
      }
    }
  },
  { root: main, rootMargin: '200px' },
)
const swatches = (colors) =>
  '<div class="swatches">' +
  colors.map((c) => `<span style="background:${color(c)}" title="${color(c)}"></span>`).join('') +
  '</div>'
function preview(a) {
  if (a.draw) {
    let scale = Math.min(9, 110 / a.height, 200 / a.width)
    if (a.category === 'Graphics') scale = Math.min(6, 140 / a.height, 300 / a.width)
    const frame = a.initial || 0
    return `<canvas data-pic="${a.id}" data-frame="${frame}" style="--width:${Math.round(a.width * scale)}px" aria-hidden="true"></canvas>`
  }
  if (a.colors) return swatches(a.colors)
  return icon(icons[a.category])
}
function card(a) {
  const level = a.category === 'Levels'
  const meta = level
    ? `<span class="rating r${ratings.indexOf(a.group)}">${tag(a)}</span><span class="dot">·</span>${a.style}`
    : esc(a.group) +
      (a.frames
        ? ' · ' + a.frames + ' frames'
        : a.colors
          ? ' · ' + (a.width ? dims(a) : a.colors.length + ' colors')
          : '')
  const title = esc(a.name)
  const finding = category === 'Findings' && !query
  const playing = current?.id === a.id && !paused
  return `<article class="${a.category}" data-id="${a.id}">
 <button class="entry" data-action="${audio(a) ? 'play' : 'inspect'}" title="${title}">
 <span class="thumb">${audio(a) ? icon(playing ? Pause : Play) : preview(a)}</span>
 <span class="desc"><span class="meta">${finding ? a.finding + ' · ' + esc(tag(a)) : meta}</span><strong>${title}</strong></span>
 ${audio(a) ? `<span class="used">${audioDescription(a)}</span><span class="code">${command(a)}</span>` : finding ? `<span class="used evidence">${esc(a.evidence)}</span>` : ''}
 <span class="address">$${hex(a.offset)}</span></button>
 ${audio(a) ? button(Layers, 'Inspect audio', 'inspect') : ''}${star(a)}</article>`
}
function dropdown(key, values, selected, ic, title) {
  return `<label class="select" title="${title}">${icon(ic, 16)}<span>${values.find((v) => v[0] === selected)?.[1]}</span>${icon(ChevronDown, 14)}<select id="${key}" aria-label="${title}">${values.map(([id, text]) => `<option value="${id}" ${selected === id ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`
}
function render(preserve = false) {
  clearInterval(hover)
  if (!rom) return
  const cat = query ? 'Search' : category
  const all =
    cat === 'Search'
      ? rom.all.filter((a) =>
          query
            .toLowerCase()
            .split(/\s+/)
            .every((t) =>
              [
                label(a.category),
                a.name,
                tag(a),
                a.style,
                hex(a.offset),
                a.finding,
                a.evidence,
                a.definition ? hex(a.definition) : '',
                audio(a) ? command(a) : '',
                a.finding === 'No placements' || a.finding === 'FM candidates'
                  ? 'possibly unused unreferenced'
                  : '',
              ]
                .join(' ')
                .toLowerCase()
                .includes(t),
            ),
        )
      : cat === 'Favorites'
        ? rom.all.filter((a) => favorites.has(a.id))
        : cat === 'Findings'
          ? rom.audit.findings
          : rom.data[cat]
  const mixed = cat === 'Search' || cat === 'Favorites'
  const grouping = (a) => (mixed ? a.category : cat === 'Findings' ? a.finding : a.group)
  const tabs = [...new Set(all.map(grouping))]
  if (cat === 'Instruments') tabs.unshift('Distinct FM')
  if (cat === 'Envelopes') tabs.unshift('Distinct patterns', 'Release endings', 'Unreferenced')
  const level = cat === 'Levels',
    fixed =
      mixed ||
      ['Music', 'Sounds', 'Instruments', 'Envelopes', 'Findings', 'Text', 'Demos', 'ROM'].includes(cat)
  matches = all.filter(
    (a) =>
      (!group ||
        grouping(a) === group ||
        (group === 'Release endings' && a.trace) ||
        (group === 'Distinct patterns' && a.pattern && !a.copyOf) ||
        (group === 'Unreferenced' && a.unreferenced) ||
        (group === 'Distinct FM' && a.kind === 'Voice' && !a.copyOf)) &&
      (!style || style === a.style),
  )
  if (order === 'name')
    matches.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  if (order === 'offset') matches.sort((a, b) => a.offset - b.offset)
  if (order === 'reverse') matches.reverse()
  if (!preserve) main.scrollTo(0, 0)
  nav()
  $('h1').innerHTML = label(cat) + ' <span>' + matches.length + '</span>'
  $('#banner p').textContent = info[cat]
  let tools =
    tabs.length <= 1
      ? ''
      : tabs.length > 8 || mixed
        ? dropdown(
            'groups',
            [['', 'All groups'], ...tabs.map((g) => [g, label(g)])],
            group,
            Layers,
            'Filter group',
          )
        : `<div class="tabs">${['', ...tabs].map((g) => `<button data-filter="${g}" class="${group === g ? 'chosen' : ''}">${g || 'All'}</button>`).join('')}</div>`
  tools += '<div class="spacer"></div>'
  if (cat === 'ROM')
    tools += '<button class="button" data-memory="512">' + icon(Microchip, 16) + ' Disassembly</button>'
  if (cat === 'Findings' || cat === 'ROM')
    tools += '<button class="button" data-action="audit">' + icon(ScanSearch, 16) + ' ROM audit</button>'
  if (level)
    tools += dropdown(
      'style',
      [['', 'All styles'], ...styles.map((s) => [s, s])],
      style,
      Mountain,
      'Terrain style',
    )
  tools += dropdown(
    'order',
    [
      ['', level ? 'Level order' : 'Default order'],
      ['name', 'Name A–Z'],
      ['reverse', 'Reverse'],
      ['offset', 'Address'],
    ],
    order,
    ArrowDownWideNarrow,
    'Sort by',
  )
  if (!fixed)
    tools += `<div class="switch">${button(LayoutGrid, 'Grid view', 'grid', list ? '' : 'chosen')}${button(List, 'List view', 'list', list ? 'chosen' : '')}</div>`
  $('#tools').innerHTML = tools
  const chosen = $('.tabs .chosen')
  if (chosen)
    chosen.parentNode.scrollLeft = Math.max(
      0,
      chosen.offsetLeft -
        chosen.parentNode.offsetLeft -
        chosen.parentNode.clientWidth / 2 +
        chosen.offsetWidth / 2,
    )
  items.className = (fixed || list ? 'rows' : 'cards') + ' cat-' + cat
  observer.disconnect()
  items.innerHTML = matches.map(card).join('')
  for (const el of $$('canvas[data-pic]')) observer.observe(el)
  $('#empty').innerHTML = matches.length
    ? ''
    : cat === 'Favorites' && !group
      ? icon(Star, 30) + '<h3>No favorites yet</h3><p>Use the star beside an asset to save it here.</p>'
      : '<h3>No matching assets</h3><button class="button" data-action="clear">Clear filters</button>'
}
function copy(txt) {
  const done = () => notice('Copied ' + txt)
  if (navigator.clipboard)
    return navigator.clipboard
      .writeText(txt)
      .then(done)
      .catch(() => notice(txt))
  const input = document.createElement('textarea')
  ;(dialog.open ? dialog : document.body).append(input)
  input.value = txt
  input.select()
  document.execCommand('copy')
  input.remove()
  done()
}
function openDialog(html, id = '') {
  clearInterval(animTimer)
  dialog.resizeObserver?.disconnect()
  dialog.className = ''
  dialog.dataset.id = id
  if (dialog.contains($('#notice'))) document.body.append($('#notice'))
  dialog.innerHTML = html
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
function close() {
  dialog.close()
  clearInterval(animTimer)
  selected = null
  trail = []
}
dialog.onclose = () => {
  dialog.resizeObserver?.disconnect()
  clearInterval(animTimer)
  selected = null
  trail = []
}
function download(blob, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
const fields = (arr) =>
  '<div class="fields">' +
  arr.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('') +
  '</div>'
const head = (name, sub, extra = '') =>
  `<div class="dialoghead"><div><small>${esc(sub)}</small><h2>${esc(name)}</h2></div>${extra}${button(X, 'Close', 'close')}</div>`
function about() {
  openDialog(
    head(filename, 'Loaded cartridge') +
      `<div class="inner"><div id="biglogo"></div>${fields([
        ['Platform', 'Sega Genesis'],
        ['Release', 'March 1992'],
        ['Region', 'JU'],
        ['Size', '1 MiB'],
        ['Product', 'GM T-15063 -00'],
        ['Checksum', '$1DE4'],
      ])}<p>Artwork, maps and sound are decoded from this cartridge in your browser. The two test records are included after the released levels. Descriptive names are editorial. Music and effects use the original Z80 driver, with duplicate bank entries preserved.</p><p>Use ← and → to browse an open collection, Esc to close and / to search. You can also drop a compatible Genesis ROM onto the page.</p><button class="button" data-action="open"> ${icon(FolderOpen)} Open ROM</button></div>`,
  )
  $('#biglogo').append(canvasOf(rom.data.Graphics[0].draw()))
}
function releasePanel(a) {
  const { steps, jumps, ticks } = a.trace
  const home = get(a.releaseChannels[0].track)
  const driver = rom.data.Envelopes.find((e) => e.driver)
  const jump = (p) => `<button class="goto" data-memory="${p}">$${hex(p)}</button>`
  const fourth = steps[3]
  const change = rom.b[a.offset + 4] & 127
  const points = steps
    .map((s) => 'H' + ((s.tick - 1) * 600) / ticks + 'V' + (s.value * 0.52 + 4))
    .join('')
  return `<div class="probe">
 <h3>Forced continuation</h3>
 <p>The reference note plays the opening only. For this test the driver advances the envelope without a new note. At tick 257 it reads $${hex(rom.b[a.offset + 3], 2)} as an absolute value. The next byte adds ${change} and takes its duration of ${fourth.duration} ticks from the adjacent ${a.offset === 0xebb14 ? 'channel program' : 'FM voice'}. The apparent pointer never branches.</p>
 <div class="timeline"><svg viewBox="0 0 600 76" preserveAspectRatio="none" aria-label="Forced attenuation across ${ticks} ticks"><path stroke="currentColor" fill="none" d="M0 4${points}H600" vector-effect="non-scaling-stroke"/><line id="marker" y2="76" stroke="#ffce80" stroke-width="2"/></svg>
 <input id="probeTick" aria-label="Envelope tick" type="range" min="1" max="${ticks}" value="257"><output id="probeState"></output></div>
 <div class="compare">${[1, 2, 257, 258, ...jumps.map((j) => j.tick)].map((t) => `<button class="button" data-tick="${t}">Tick ${t.toLocaleString()}</button>`).join('')}</div>
 <p>${a.offset === 0xebb14 ? 'Continued reads eventually settle on a zero increment every 256 ticks at attenuation 1.' : 'The first jump enters the Z80 driver image at RAM $00FF. Continued reads reach the default mute loop at $0332.'} Offsets below refer to the source cartridge.</p>
 ${jumps.map((j) => `<div class="compare">Tick ${j.tick.toLocaleString()} · ${jump(j.source)} → ${jump(j.target)}</div>`).join('')}
 <button class="link" data-link="${home.id}">Inspect original ${home.name} ${icon(ArrowRight, 14)}</button>
 ${a.offset === 0xec812 ? `<button class="link" data-link="${driver.id}">Inspect default mute ${icon(ArrowRight, 14)}</button>` : ''}</div>`
}
function bindProbe(a) {
  const input = $('#probeTick')
  function update() {
    const tick = Number(input.value)
    const step = a.trace.steps.findLast((s) => s.tick <= tick)
    $('#marker').setAttribute('x1', ((tick - 1) * 600) / a.trace.ticks)
    $('#marker').setAttribute('x2', ((tick - 1) * 600) / a.trace.ticks)
    $('#probeState').innerHTML =
      `<span>Tick ${tick.toLocaleString()}</span><span>Attenuation ${step.value}</span><span>Ticks left ${step.duration - (tick - step.tick)}</span><button class="goto" data-memory="${step.offset}">$${hex(step.offset)} ↗</button>`
  }
  input.oninput = update
  for (const button of $$('[data-tick]'))
    button.onclick = () => {
      input.value = button.dataset.tick
      update()
    }
  update()
}

function inspect(a) {
  if (!a) return
  if (a.category === 'ROM') return memory(a)
  if (a.category === 'Demos') return demo(a)
  selected = a
  const level = a.category === 'Levels',
    animated = a.frames > 1
  const index = matches.indexOf(a)
  const arrows = trail.length
    ? button(SkipBack, 'Back to previous asset', 'goback')
    : matches.length > 1 && index >= 0
      ? button(ChevronLeft, 'Previous asset', 'prev') + button(ChevronRight, 'Next asset', 'next')
      : ''
  let body = head(a.name, label(a.category) + ' / ' + tag(a), arrows + star(a))
  if (a.draw) {
    body +=
      '<div class="stage"><div class="art"><canvas id="picture"></canvas></div></div><div class="controls">'
    if (level)
      body += ['Terrain', 'Objects', 'Steel']
        .map(
          (l, i) =>
            `<label><input type="checkbox" name="${l.toLowerCase()}" ${i !== 2 ? 'checked' : ''}>${l}</label>`,
        )
        .join('')
    if (animated || level) body += button(Pause, 'Pause animation', 'animate')
    if (animated)
      body += `<input type="range" aria-label="Frame" id="frame" min="0" max="${a.frames - 1}" value="0"><output id="num"></output>`
    body +=
      '<div class="spacer"></div>' +
      button(Monitor, 'Change background', 'backdrop') +
      button(Grid2x2, 'Tile grid', 'pixels') +
      button(ZoomOut, 'Zoom out', 'minus') +
      '<output id="zoom">Fit</output>' +
      button(ZoomIn, 'Zoom in', 'plus') +
      button(Maximize, 'Expand viewer', 'full') +
      button(Download, 'Save frame as PNG', 'download') +
      '</div>'
  }
  body += '<div class="inner">'
  if (level) {
    body += fields([
      ['Lemmings', a.total],
      ['To save', a.save + '%'],
      ['Release rate', a.rate],
      ['Time', a.minutes + ' min'],
      ['Style', a.style],
      ['Map', pad(a.mapId, 3)],
    ])
    body +=
      '<div class="skills">' +
      skills
        .map(
          (s, i) =>
            `<div class="${a.tools[i] ? '' : 'off'}"><canvas></canvas><b>${a.tools[i]}</b><small>${s}</small></div>`,
        )
        .join('') +
      '</div>'
    if (a.song)
      body += `<button class="button track" data-play="Music-${a.song - 1}">${icon(Music2)} Track ${pad(a.song)} ${icon(Play, 14)}</button>`
  }
  if (a.evidence)
    body += `<section class="research"><strong>${a.finding}</strong><p>${esc(a.evidence)}</p></section>`
  if (a.offset === 0x1680 && a.template)
    body += `<div class="testsound"><label>Bank<select id="bank" aria-label="Sound bank">${seq(4, (i) => `<option value="${i}">${i}</option>`).join('')}</select></label><label>Code<select id="cue" aria-label="Sound code"></select></label><button class="button" data-action="audition">${icon(Play, 15)} Play</button></div>`
  if (a.template && a.offset !== 0x1680)
    body +=
      '<p>Static reconstruction from the cartridge text layout. Values supplied during gameplay are blank.</p>'
  if (a.levels?.length)
    body += `<details class="placements"><summary>Used in ${a.levels.length} level records</summary><div>${a.levels.map((l) => `<button data-link="${l.id}"><span>${tag(l)} · ${esc(l.name)}</span>${icon(ArrowRight, 14)}</button>`).join('')}</div></details>`
  if (a.copyOf)
    body += `<button class="link" data-link="${a.copyOf.id}">Compare with ${esc(a.copyOf.name)} ${icon(ArrowRight, 14)}</button>`
  if (a.kind === 'Voice') {
    body += fields([
      ['Bank', a.bank],
      ['Algorithm', a.algorithm],
      ['Feedback', a.feedback],
      ['Transpose', a.transpose],
      ['$E0 matches', a.refs.length],
    ])
    body +=
      '<p>Audition a reference note using this 30-byte patch in the original sound driver. Pointer matches are static and do not establish playback in the game.</p>'
    body +=
      '<pre>' +
      ['DT / MUL', 'TL', 'RS / AR', 'AM / D1R', 'D2R', 'SL / RR', 'SSG-EG']
        .map(
          (name, i) =>
            name.padEnd(12) +
            [...rom.b.slice(a.offset + i * 4, a.offset + i * 4 + 4)].map((n) => hex(n, 2)).join('  '),
        )
        .join('\n') +
      '</pre>'
    if (a.refs.length)
      body += `<details class="placements"><summary>Direct pointer matches</summary><div>${a.refs.map((p) => `<button data-memory="${p}">$${hex(p)} ${icon(ArrowRight, 14)}</button>`).join('')}</div></details>`
  }
  if (a.absentInSweep && !a.finding)
    body += '<p>The playback sweep did not read the start of this record or a matching copy.</p>'
  if (a.alternate)
    body += `<button class="link" data-link="${a.alternate.id}">Inspect skipped passage · channel ${a.alternate.channels[0].id} ${icon(ArrowRight, 14)}</button>`
  if (a.original) {
    body += `<div class="compare"><button class="button" data-mode="solo">${icon(Play, 14)} Solo preview</button><button class="button" data-mode="full">${icon(Play, 14)} Reconstructed mix</button><button class="button" data-mode="stock">${icon(Play, 14)} Original mix</button><button class="button" data-action="stop">${icon(Pause, 14)} Stop</button></div>
    <button class="link" data-memory="${a.patch}">Preview change at $${hex(a.patch)} · ${a.target ? 'redirect to $' + hex(a.target) : 'replace $FF with $ED'} ${icon(ArrowRight, 14)}</button>
    <button class="link" data-link="${a.original.id}">Inspect ${esc(a.original.name)} ${icon(ArrowRight, 14)}</button>`
  }
  if (a.steps)
    body += `<details class="placements"><summary>Motion script · ${a.steps.length} steps</summary><div>${a.steps
      .map(
        (s, i) =>
          `<button data-memory="${a.definition ? a.definition + 6 * i : a.offset + (a.stepStride || 2) * i}"><span>${pad(i + 1)} · ${s.strip ? 'Intro ' + pad(s.strip) + ' · ' : ''}pose ${s.frame}</span><code>${Object.entries(
            s,
          )
            .filter(([k]) => !['strip', 'frame'].includes(k))
            .map(([k, v]) => k + ' ' + v)
            .join(' · ')}</code>${icon(ArrowRight, 14)}</button>`,
      )
      .join('')}</div></details>`
  if (a.pattern) {
    const values = a.pattern.map((s) => s.value),
      low = Math.min(0, ...values),
      high = Math.max(1, ...values)
    const points = values
      .map(
        (v, i) =>
          'H' +
          (i * 380) / values.length +
          'V' +
          (a.kind === 'Pitch'
            ? 93 - ((v - low) / (high - low)) * 86
            : 7 + ((v - low) / (high - low)) * 86),
      )
      .join('')
    body += fields([
      ['Bank', a.driver ? 'Z80' : a.bank],
      ['Steps', values.length],
      ['Commands', a.commands.length],
      ['Loop', a.loop ? '$' + hex(a.loop) : '—'],
    ])
    body += `<svg class="pcm" viewBox="-2 0 384 100" preserveAspectRatio="none" aria-label="${a.kind} by step"><path d="M0 50${points}H380" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <p>${a.kind === 'Pitch' ? 'Signed pitch offsets' : 'Attenuation values, with louder steps at the top'}. Each step has equal width. ${a.trace ? 'The four opening steps include the first forced read beyond the record. ' : ''}${a.silent ? 'This pattern starts muted.' : 'Previewed on a reference FM note in the cartridge driver.'}</p>
    <pre>${a.pattern.map((s) => s.value + (s.ticks === 1 ? '' : ' × ' + s.ticks)).join('   ')}</pre>`
  }
  if (a.trace) body += releasePanel(a)
  if (a.driver)
    for (const p of a.refs)
      body += `<button class="link" data-memory="${p}">${p === a.refs[0] ? 'FM' : 'PSG'} initialization · $${hex(p)} ${icon(ArrowRight, 14)}</button>`
  for (const e of rom.data.Envelopes.filter((e) => e.releaseChannels?.some((c) => c.track === a.id)))
    body += `<button class="link" data-link="${e.id}">Inspect disabled release · channels 3 and 4 ${icon(ArrowRight, 14)}</button>`
  if (a.commands?.length)
    body += `<details class="placements"><summary>Sequence references · ${a.commands.length}</summary><div>${a.commands.map((p) => `<button data-memory="${p}"><span>${esc(rom.audit.sound.events.get(p).name)}</span><code>$${hex(p)}</code>${icon(ArrowRight, 14)}</button>`).join('')}</div></details>`
  if (a.mirror)
    body += `<button class="link" data-memory="${a.mirror}">Matching header in bank 1 · $${hex(a.mirror)} ${icon(ArrowRight, 14)}</button>`
  if (a.kind === 'Cue')
    body += `<p>Table index $${hex(a.code, 2)} · sequence cue ${a.code + 1}. Banks 0 and 1 contain the same table and channel programs. ${a.silent ? 'This stream immediately ends. It produces no sound.' : 'Playback redirects one entry in the player’s private memory to audition the original cue.'}</p><button class="link" data-memory="${a.offset + 32768}">Bank 1 · $${hex(a.offset + 32768)} ${icon(ArrowRight, 14)}</button>`
  if (audio(a) && !a.original) {
    body +=
      `<button class="button track" data-play="${a.id}">Play / Pause ${icon(Play)}</button>` +
      (a.kind
        ? ''
        : fields([
            ['Bank', a.bank],
            ['Code', '$' + hex(a.code, 2)],
            ['Format', a.bank >= 2 ? 'PCM' : 'FM / PSG'],
          ]))
    if (a.sample) {
      const samples = rom.b.subarray(a.sample, a.sample + a.size)
      const bars = seq(384, (i) => {
        const block = samples.subarray((i * a.size) / 384, ((i + 1) * a.size) / 384)
        return 'M' + i + ' ' + Math.min(...block) + 'V' + Math.max(...block)
      }).join('')
      body += `<svg class="pcm" viewBox="0 0 384 256" preserveAspectRatio="none" aria-label="PCM waveform"><path stroke="currentColor" d="${bars}"/></svg><button class="link" data-memory="${a.sample}">${a.size.toLocaleString()} PCM bytes at $${hex(a.sample)} ${icon(ArrowRight, 14)}</button>`
    }
    if (a.codes?.length > 1)
      body +=
        '<p>Codes ' +
        a.codes.map((c) => '$' + hex(c, 2)).join(', ') +
        ' point to this same sequence.</p>'
    if (a.links.length)
      body +=
        '<h3>Used in</h3>' +
        a.links
          .map(
            (l) =>
              `<button class="link" data-link="${l.id}">${tag(l)} · ${esc(l.name)} ${icon(ArrowRight, 14)}</button>`,
          )
          .join('')
  }
  if (a.channels)
    body += `<details class="placements"><summary>Channel programs · ${a.channels.length}</summary><div>${a.channels.map((c, i) => `<section class="channel"><button data-memory="${c.address}"><span>Channel ${c.id} · ${c.events.length} events</span><code>$${hex(c.address)}</code>${icon(ArrowRight, 14)}</button>${!a.original && !a.silent && rom.b[c.address] !== 255 ? `<button data-solo="${i}">${icon(Play, 13)} Solo</button>` : ''}</section>`).join('')}</div></details>`
  if (level) {
    const row = ({ asset, x, y, flags }) =>
      `<button data-link="${asset.id}"><span>${esc(asset.name)}</span><code>x ${x} · y ${y}</code><code>flags $${hex(flags, 2)}</code>${icon(ArrowRight, 14)}</button>`
    body += `<details class="placements"><summary>Map contents · ${a.props.length} objects · ${a.parts.length} terrain pieces · ${a.steel.length} steel areas</summary>
  <div>${a.props.map(row).join('')}${a.parts.map(row).join('')}${a.steel.map((o) => `<span>Steel · ${o.width} × ${o.height} · x ${o.x} · y ${o.y}</span>`).join('')}</div></details>`
  }
  if (a.colors)
    body += `<div class="colors">${a.colors.map((c) => `<button style="background:${color(c)}" data-copy="${color(c)}" title="Copy ${color(c)}" aria-label="Copy ${color(c)}">${!a.draw ? color(c) : ''}</button>`).join('')}</div>`
  if (a.category === 'Text') {
    body +=
      '<pre>' +
      esc(
        a.encoded
          ? a.name +
              '\n' +
              [...rom.b.slice(a.offset, a.offset + a.length)].map((n) => hex(n, 2)).join(' ')
          : String.fromCharCode(...rom.b.slice(a.offset, a.offset + a.length)),
      ) +
      '</pre><button class="button" data-copy="' +
      esc(a.name) +
      '">' +
      icon(Copy) +
      ' Copy text</button>'
    if (a.level) body += ` <button class="button" data-link="${a.level.id}">View level</button>`
  }
  body += `<div class="foot"><span>${a.draw ? dims(a) + ' px' : a.colors ? a.colors.length + ' colors' : a.length ? a.length + (a.length === 1 ? ' byte' : ' bytes') : 'Z80 sound driver'}${a.tiles ? ' · ' + a.tiles + ' tiles' : ''}${level ? ' · ' + a.parts.length + ' pieces · ' + a.props.length + ' objects' : ''}</span>${a.definition ? `<button data-memory="${a.definition}">Mapping $${hex(a.definition)} ${icon(ArrowRight, 14)}</button>` : ''}<button data-memory="${a.offset}">ROM $${hex(a.offset)} ${icon(ArrowRight, 14)}</button>${level ? `<button data-memory="${a.address}">Map $${hex(a.address)} ${icon(ArrowRight, 14)}</button>` : ''}</div></div>`
  openDialog(body, a.id)
  if (a.trace) bindProbe(a)
  if ($('#bank')) {
    const updateCodes = () => {
      const bank = +$('#bank').value
      const options = [...rom.data.Music, ...rom.data.Sounds].filter(
        (a) => a.bank === bank && !a.original,
      )
      $('#cue').innerHTML = options
        .flatMap((a) =>
          (a.codes || [a.code]).map(
            (c) =>
              `<option data-id="${a.id}" value="${c}">$${hex(c, 2)} · ${esc(a.name)}${a.code !== c ? ' (alias)' : ''}</option>`,
          ),
        )
        .join('')
    }
    $('#bank').onchange = () => {
      updateCodes()
      paint()
    }
    $('#cue').onchange = paint
    updateCodes()
  }
  if (current)
    for (const el of $$('[data-play]'))
      el.innerHTML =
        icon(current.id === el.dataset.play && !paused ? Pause : Play, 15) +
        ' ' +
        get(el.dataset.play).name
  if (!a.draw) return
  if (level)
    $$('.skills canvas').forEach((el, i) =>
      canvasOf(rom.data.Sprites[[6, 22, 10, 14, 20, 16, 18, 15][i]].draw(4), el),
    )
  const canvas = $('#picture'),
    stage = $('.stage'),
    zoom = $('#zoom')
  let frame = a.initial || 0,
    playing = (animated || level) && !matchMedia('(prefers-reduced-motion: reduce)').matches,
    scale = 0,
    grid = false
  if (!level && a.category !== 'Graphics') stage.classList.add('checkers')
  function resize() {
    const fit = Math.min((stage.clientWidth - 24) / a.width, (stage.clientHeight - 24) / a.height, 22)
    const ratio = scale || fit
    stage.style.setProperty('--tile', ratio * 8 + 'px')
    canvas.style.width = ratio * a.width + 'px'
    canvas.style.height = ratio * a.height + 'px'
    zoom.textContent = scale ? scale + '×' : 'Fit'
  }
  function paint() {
    const layers = Object.fromEntries(
      $$('.controls input[type=checkbox]').map((el) => [el.name, el.checked]),
    )
    if ($('#bank')) Object.assign(layers, { bank: +$('#bank').value, code: +$('#cue').value })
    canvasOf(a.draw(frame, layers), canvas)
    if (animated) {
      $('#frame').value = frame
      $('#num').textContent = frame + 1 + ' / ' + a.frames
    }
  }
  function toggle(on) {
    playing = on
    const el = $('[data-action="animate"]')
    el.outerHTML = button(on ? Pause : Play, on ? 'Pause animation' : 'Play animation', 'animate')
  }
  function act(key) {
    if (key === 'animate') toggle(!playing)
    if (key === 'plus' || key === 'minus') {
      const v = scale || canvas.clientWidth / a.width
      const x =
        (stage.scrollLeft + stage.clientWidth / 2 - canvas.offsetLeft - canvas.parentNode.offsetLeft) /
        canvas.clientWidth
      const y =
        (stage.scrollTop + stage.clientHeight / 2 - canvas.offsetTop - canvas.parentNode.offsetTop) /
        canvas.clientHeight
      scale =
        key === 'plus'
          ? Math.min(64, Math.floor(v) + 1)
          : Math.max(0.25, v <= 1 ? v / 2 : Math.ceil(v) - 1)
      resize()
      stage.scrollLeft = canvas.clientWidth * x - stage.clientWidth / 2
      stage.scrollTop = canvas.clientHeight * y - stage.clientHeight / 2
    }
    if (key === 'backdrop') {
      stage.classList.toggle('checkers')
    }
    if (key === 'pixels') {
      grid = !grid
      stage.classList.toggle('grid', grid)
      $('[data-action="pixels"]').classList.toggle('chosen', grid)
    }
    if (key === 'full') {
      const big = dialog.classList.toggle('large')
      $('[data-action="full"]').outerHTML = button(
        big ? Minimize : Maximize,
        big ? 'Restore size' : 'Expand viewer',
        'full',
      )
      scale = 0
      resize()
    }
    if (key === 'download') canvas.toBlob((blob) => download(blob, a.name + '-' + pad(frame) + '.png'))
  }
  $('.controls').onclick = (e) => act(e.target.closest('[data-action]')?.dataset.action)
  $('.controls').oninput = (e) => {
    if (e.target.id === 'frame') {
      frame = +e.target.value
      toggle(false)
    }
    paint()
  }
  zoom.onclick = () => {
    scale = 0
    resize()
  }
  paint()
  resize()
  const ro = new ResizeObserver(resize)
  ro.observe(stage)
  dialog.resizeObserver = ro
  if (!playing && (animated || level)) toggle(false)
  if (animated || level)
    animTimer = setInterval(
      () => {
        if (playing) {
          frame = (frame + 1) % (a.frames || 5040)
          paint()
        }
      },
      level ? 160 : 120,
    )
}
function demo(a) {
  selected = a
  openDialog(
    head(
      a.name,
      'Demo inputs / ' + a.group,
      button(ChevronLeft, 'Previous demo', 'prev') + button(ChevronRight, 'Next demo', 'next') + star(a),
    ) +
      `
 <div class="inner"><canvas id="mapref"></canvas>
 <p>Each colored mark indicates a pressed button. Drag across a timeline to read its input byte.</p>
 ${[a.samples, a.secondary].map((samples, i) => `<section class="demo"><div class="foot"><span>Stream ${i + 1} · ${samples.length} samples</span><button data-memory="${i ? a.second : a.offset}">$${hex(i ? a.second : a.offset)} ${icon(ArrowRight, 14)}</button></div><canvas width="${samples.length}" height="60"></canvas><input type="range" min="0" max="${samples.length - 1}" value="0" aria-label="Stream ${i + 1} sample"><output></output></section>`).join('')}
 <button class="button" data-link="${a.level.id}">View ${tag(a.level)} ${icon(ArrowRight, 15)}</button></div>`,
    a.id,
  )
  canvasOf(a.level.draw(), $('#mapref'))
  $$('.demo').forEach((el, i) => {
    const input = el.querySelector('input'),
      canvas = el.querySelector('canvas'),
      c = canvas.getContext('2d')
    const samples = i ? a.secondary : a.samples,
      names = ['Up', 'Down', 'Left', 'Right', 'B', 'C', 'A', 'Start']
    const update = () => {
      const n = +input.value,
        v = samples[n]
      el.querySelector('output').textContent =
        'Sample ' +
        (n + 1) +
        ' · $' +
        hex(v, 2) +
        ' · ' +
        (names.filter((_, k) => v & (1 << k)).join(' + ') || 'No input')
      c.clearRect(0, 0, samples.length, 60)
      samples.forEach((v, x) => {
        for (let k = 0; k < 8; k++)
          if (v & (1 << k)) {
            c.fillStyle = [
              '#81f1af',
              '#54b1ff',
              '#fe9c7d',
              '#e1b5ff',
              '#e1e673',
              '#ffa1bf',
              '#a4aaff',
              '#fff',
            ][k]
            c.fillRect(x, k * 8, 1, 6)
          }
      })
      c.fillStyle = 'white'
      c.fillRect(n, 0, Math.ceil(samples.length / 800), 60)
    }
    input.oninput = update
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      canvas.onpointermove(e)
    }
    canvas.onpointermove = (e) => {
      if (canvas.hasPointerCapture(e.pointerId)) {
        input.value = Math.floor((e.offsetX / canvas.clientWidth) * samples.length)
        update()
      }
    }
    update()
  })
}
function memory(a) {
  const addr = a.offset
  const region = rom.data.ROM.find((r) => r.offset <= addr && addr < r.end)
  const back = selected
  const filter = $('#rangeFilter')?.value
  if (filter !== undefined) auditBack = { filter, scroll: $('.ranges').scrollTop }
  openDialog(
    head(
      region.name,
      'ROM browser',
      back
        ? button(ChevronLeft, 'Back to asset', 'return')
        : filter !== undefined
          ? button(ChevronLeft, 'Back to ROM audit', 'auditreturn')
          : '',
    ) +
      `<div class="inner">
 <form id="jump">${button(ChevronLeft, 'Previous page', 'earlier')}<label>$<input aria-label="Hex address" maxlength="6" value="${hex(addr)}"></label><button class="button" type="submit">Go</button>${button(ChevronRight, 'Next page', 'later')}<span>of $0FFFFF</span></form>
 <p id="sourceSpan"></p><section id="decoded"></section><pre id="bytes"></pre>
 <h3>4-bit tile interpretation</h3><select aria-label="Tile colors" id="tilepal">${rom.data.Palettes.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select>
 <canvas id="raw"></canvas><p>Each tile uses 32 bytes. Compressed data and code can look like noise. Choose a palette to inspect the raw patterns.</p></div>`,
  )
  const history = []
  let p = addr
  const update = () => {
    $('#jump input').value = hex(p)
    $('.dialoghead h2').textContent = rom.data.ROM.find((r) => r.offset <= p && p < r.end).name
    const r = rom.audit.ranges.find((r) => r.start <= p && r.end > p)
    $('#sourceSpan').textContent = r.label + ' · $' + hex(r.start) + ' – $' + hex(r.end - 1)
    const { records, incoming } = dataFor(rom)
    let start = p
    while (start > r.start && !records.has(start) && p - start < 256) start--
    let lines = '',
      i = records.get(start)
    const jump = (q, t) => `<button class="goto" data-goto="${q}">${t || '$' + hex(q)}</button>`
    for (let n = 0; i && n < 12; n++) {
      lines += `<div>${jump(i.start)} <b>${esc(i.label)}</b> <span>${esc(i.operands)}</span> ${i.flag ? '<em>' + i.flag + '</em>' : ''} ${i.refs.length ? i.refs.map((q) => jump(q, '→ $' + hex(q))).join(' ') : ''}</div>`
      i = records.get(i.end)
    }
    const refs = incoming.get(p) || []
    const { detached, slots, writers } = rom.audit.code
    const review = detached.find((t) => p >= t.start && p < t.end)
    const tail = rom.audit.bankEnds.find((t) => t.padding && t.end === p)
    const boot = rom.audit.bootCheck
    const continuation = slots.get(start)
    const assignments = writers.filter((w) => w.jump === start)
    const context =
      (review
        ? `<p>${esc(review.label)}</p><p>${review.instructions} ${review.instructions === 1 ? 'instruction' : 'instructions'} in this range. ${review.predecessor !== undefined ? 'The preceding ' + review.barrier + ' at ' + jump(review.predecessor) + ' prevents fallthrough.' : 'Embedded data precedes this range.'} Neither control flow check found an entry. The cold boot checksum reads these bytes at ${jump(boot.read)}.</p>`
        : '') +
      (tail
        ? `<p>${tail.jump ? 'Effect 127 ends with a jump at ' + jump(tail.jump) + ' to ' + jump(tail.target) + '.' : 'The length at ' + jump(tail.count) + ' specifies ' + tail.size.toLocaleString() + ' bytes starting at ' + jump(tail.sample) + '.'} The last sound byte is ${jump(tail.end - 1)}. A single zero precedes the even start of FF fill at ${jump(tail.fill)}.</p>
      <p>The cold boot checksum at ${jump(boot.read)} includes this zero. No sound read was observed. Alignment is inferred.</p>
      <button class="link" data-link="${tail.asset}">Inspect ${tail.name} · Bank ${tail.bank} ${icon(ArrowRight, 14)}</button>`
        : '') +
      (start === boot.read
        ? `<p>The loop adds ${boot.words.toLocaleString()} words from $000200 through $0FFFFF. The comparison at ${jump(boot.compare)} checks the sum against ${jump(0x18e)}. Both bank tails and the 24 disconnected code ranges are included as data.</p>`
        : '') +
      (continuation
        ? `<p>Push return to ${jump(continuation.target)} · reached from ${continuation.from.map((p) => jump(p)).join(' ')}</p>`
        : '') +
      (assignments.length
        ? `<p>Handler assignments ${assignments.map((w) => jump(w.store)).join(' ')}</p>`
        : '')
    const issue = rom.audit.sound.issues.find(
      (t) => t.start >= start && t.start < (records.get(start)?.end || p + 1),
    )
    const at = rom.audit.sound.events.get(start)
    const parents = at
      ? rom.all.filter(
          (a) =>
            a.channels &&
            at.headers.some(
              (h) => a.offset === h || (a.kind === 'Cue' && a.offset + 32768 === h) || a.mirror === h,
            ),
        )
      : []
    const assets = rom.all.filter(
      (a) =>
        a.category !== 'ROM' &&
        (a.offset === p ||
          a.definition === p ||
          a.mirror === p ||
          (a.kind === 'Cue' && a.offset + 32768 === p)),
    )
    $('#decoded').innerHTML =
      (history.length
        ? '<button class="link" data-back>← Return to $' + hex(history.at(-1)) + '</button>'
        : '') +
      context +
      (issue ? '<p>' + esc(issue.label) + '</p>' : '') +
      (parents.length
        ? `<details class="placements"><summary>Channel programs · ${parents.length}</summary><div>${parents.map((a) => `<button data-link="${a.id}">${esc(a.name)} · bank ${a.bank} ${icon(ArrowRight, 14)}</button>`).join('')}</div></details>`
        : '') +
      assets
        .map(
          (a) =>
            `<button class="link" data-link="${a.id}">${esc(a.name)} ${icon(ArrowRight, 14)}</button>`,
        )
        .join('') +
      (refs.length
        ? `<details class="placements"><summary>References · ${refs.length}</summary><div>${refs.map((t) => jump(t)).join('')}</div></details>`
        : '') +
      (lines ? `<div class="listing">${lines}${i ? jump(i.start, 'Next lines →') : ''}</div>` : '')
    $('#bytes').textContent = seq(12, (i) => {
      const o = p + i * 16,
        row = rom.b.slice(o, o + 16)
      return row.length
        ? hex(o) +
            '  ' +
            [...row].map((v) => hex(v, 2)).join(' ') +
            '  ' +
            [...row].map((v) => (v >= 32 && v < 127 ? String.fromCharCode(v) : '.')).join('')
        : ''
    }).join('\n')
    const colors = rom.data.Palettes[$('#tilepal').value].colors
    canvasOf(rom.sheet(rom.b.subarray(p), 32, 192, colors.concat(colors)), $('#raw'))
  }
  $('#decoded').onclick = (e) => {
    if (e.target.closest('[data-back]')) {
      p = history.pop()
      update()
      return
    }
    const button = e.target.closest('[data-goto]')
    if (button) {
      if (p !== +button.dataset.goto) history.push(p)
      p = +button.dataset.goto
      update()
    }
  }
  $('#tilepal').value = 15
  $('#tilepal').onchange = update
  $('#jump').onsubmit = (e) => {
    e.preventDefault()
    const n = $('#jump input').value
    if (/^[0-9a-f]{1,6}$/i.test(n) && parseInt(n, 16) < rom.b.length) {
      p = parseInt(n, 16)
      update()
    } else $('#jump input').select()
  }
  $('#jump').onclick = (e) => {
    const key = e.target.closest('button')?.dataset.action
    if (!key) return
    e.preventDefault()
    p = Math.min(rom.b.length - 1, Math.max(0, p + (key === 'earlier' ? -192 : 192)))
    update()
  }
  update()
}
let current,
  activeCode,
  ctx,
  worker,
  gain,
  paused = false,
  volume = 0.72,
  clock,
  start,
  timeUpdate
const player = $('#player')
function refresh() {
  for (const el of $$('article:has(.entry[data-action=play])')) {
    const isPlaying = current?.id === el.dataset.id && !paused
    el.classList.toggle('playing', isPlaying)
    el.querySelector('.thumb').innerHTML = icon(isPlaying ? Pause : Play)
  }
  if (current) {
    $('#toggle').innerHTML = icon(paused ? Play : Pause, 19)
    $('#toggle').title = paused ? 'Play' : 'Pause'
    $('#toggle').setAttribute('aria-label', paused ? 'Play' : 'Pause')
  }
  for (const el of $$('[data-play]'))
    el.innerHTML =
      icon(current?.id === el.dataset.play && !paused ? Pause : Play, 15) +
      ' ' +
      get(el.dataset.play).name
}
function stop() {
  worker?.terminate()
  worker = null
  clearInterval(timeUpdate)
  ctx?.close()
  ctx = null
  current = null
  paused = false
  player.hidden = true
  document.body.classList.remove('listening')
  refresh()
}
function toggle() {
  if (!ctx) return
  paused = !paused
  if (paused) ctx.suspend()
  else ctx.resume()
  refresh()
}
let activeOptions = {}
function play(a, replay = false, code = a?.code, options = {}) {
  if (!a) return
  if (current === a && !replay && !activeOptions.full && activeOptions.solo === undefined)
    return toggle()
  stop()
  current = a
  activeOptions = options
  activeCode = code
  ctx = new AudioContext()
  gain = ctx.createGain()
  gain.gain.value = volume
  gain.connect(ctx.destination)
  player.hidden = false
  document.body.classList.add('listening')
  player.innerHTML = `<span class="album">${icon(icons[a.category], 23)}</span><div class="song"><strong>${a.name}</strong><small>${options.full ? 'Reconstructed mix' : options.solo !== undefined ? 'Solo channel ' + rom.b[options.solo] : a.original ? 'Solo preview' : a.group} · ${command({ ...a, code })}</small></div>
 ${button(SkipBack, 'Previous', 'backtrack')}<button class="icon" data-action="toggle" id="toggle"></button>${button(SkipForward, 'Next', 'forwardtrack')}${button(RotateCcw, 'Restart', 'replay')}
 <output id="time">0:00</output><canvas id="wave" width="300" height="32"></canvas>${button(Volume2, 'Mute', 'mute')}<input type="range" min="0" max="1" step=".01" value="${volume}" id="volume" aria-label="Volume">${button(X, 'Stop and close', 'stop')}`
  const volumeInput = $('#volume')
  volumeInput.oninput = () => {
    volume = gain.gain.value = +volumeInput.value
    $('[data-action="mute"]').innerHTML = icon(volume ? Volume2 : VolumeX)
  }
  const analyser = ctx.createAnalyser()
  gain.connect(analyser)
  analyser.fftSize = 512
  analyser.smoothingTimeConstant = 0.65
  const graph = $('#wave').getContext('2d'),
    freq = new Uint8Array(analyser.frequencyBinCount)
  let pending = 0,
    silent = 0,
    ended = false
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  clock = 0
  start = null
  const request = (chunks, initial) => {
    pending += chunks
    worker.postMessage({
      chunks,
      rom: initial ? rom.b : null,
      bank: a.bank,
      code,
      kind: a.kind,
      offset: a.offset,
      solo: a.solo,
      patch: a.patch,
      target: a.target,
      sourceCode: a.original?.code,
      ...options,
    })
  }
  worker.onerror = () => {
    stop()
    notice('The sound driver could not start.')
  }
  worker.onmessage = ({ data }) => {
    if (data.error) {
      stop()
      notice(data.error)
      return
    }
    pending--
    if (ended) return
    const buffer = ctx.createBuffer(2, 4096, 53267)
    const l = buffer.getChannelData(0),
      r = buffer.getChannelData(1)
    let peak = 0
    for (let i = 0; i < 4096; i++) {
      l[i] = data.samples[i * 2]
      r[i] = data.samples[i * 2 + 1]
      peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]))
    }
    silent = peak < 0.0005 ? silent + 1 : 0
    if (silent > 10 && a.category !== 'Music') {
      ended = true
      return
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(gain)
    if (clock < ctx.currentTime) clock = ctx.currentTime + 0.09
    start ??= clock
    source.start(clock)
    clock += buffer.duration
  }
  request(12, true)
  timeUpdate = setInterval(() => {
    if (paused) return
    if (ended && ctx.currentTime >= clock) {
      stop()
      return
    }
    if (!ended && pending < 4 && clock - ctx.currentTime < 0.55) request(9)
    const s = start === null ? 0 : Math.floor(Math.max(0, ctx.currentTime - start))
    $('#time').textContent = Math.floor(s / 60) + ':' + pad(s % 60)
    analyser.getByteFrequencyData(freq)
    graph.clearRect(0, 0, 300, 32)
    graph.fillStyle = '#78e9b0'
    freq.slice(0, 60).forEach((v, i) => {
      const h = 1 + v / 9
      graph.fillRect(i * 5, 16 - h / 2, 3, h)
    })
  }, 60)
  refresh()
}
function step(n) {
  if (!selected) return
  const i = matches.indexOf(selected)
  if (i >= 0 && matches.length) inspect(matches[(i + n + matches.length) % matches.length])
}
function adjacent(n) {
  if (!current) return
  let l = matches.filter(audio)
  if (!l.includes(current)) l = rom.data[current.category].filter(audio)
  play(l[(l.indexOf(current) + n + l.length) % l.length], true)
}
let auditBack
function auditReport() {
  selected = null
  const { ranges, totals, streams, code, sound, bootCheck, bankEnds, playbackCheck } = rom.audit
  const sequenceReturns = [...sound.events.values()].filter((e) => e.returns)
  const fallthroughs = sequenceReturns.filter((e) => e.returns.includes(e.end))
  const colors = ['#91aad1', '#9e98cf', '#e39ac4', '#81f1af', '#4b546b', '#ffcf80', '#66c8ed', '#ff9477']
  const entries = Object.entries(totals)
  openDialog(
    head('ROM audit', 'T-15063 · CRC32 F015C2AD') +
      `<div class="inner audit">
    <div class="distribution">${entries.map(([, n], i) => `<span style="background:${colors[i]};flex:${n}"></span>`).join('')}</div>
    <div class="legend">${entries.map(([key, n], i) => `<div><i style="background:${colors[i]}"></i>${key}<b>${n.toLocaleString()} B</b></div>`).join('')}</div>
    <p>Each of the 1,048,576 bytes is counted once. Indexed regions include asset tables, ${streams.length} compressed tile streams and complete demo slots. Fill consists of verified $FF bytes.</p>
    <h3>Cold boot and gameplay</h3>
    <p>The startup checksum reads both trailing zeros and all ${code.entryCheck.detachedBytes.toLocaleString()} bytes of disconnected code. Across ${playbackCheck.frames.toLocaleString()} emulated frames we saw no further data reads of those bytes and no execution of the 534 instructions.</p>
    <details class="placements"><summary>Checksum · $${hex(bootCheck.expected, 4)} · ${bootCheck.words.toLocaleString()} words</summary>
    <p>Cold boot adds each word from $000200 through $0FFFFF once. Changing either zero to 01 in emulator memory raised the sum to $1DE5 and set the failure flag. A later restart skips the check while RAM $FFFE0A remains set.</p>
    <div>${[
      [0x18e, 'Header checksum'],
      [0x1d88, 'Check startup flag'],
      [bootCheck.read, 'Read the next word'],
      [bootCheck.compare, 'Compare with header'],
    ]
      .map(
        ([p, label]) =>
          `<button data-memory="${p}"><span>${label}</span><code>$${hex(p)}</code></button>`,
      )
      .join('')}</div></details>
    <details class="placements"><summary>Sound bank tails · 2 likely alignment bytes</summary>
    <p>Only banks 1 and 3 need a zero to bring the next address to an even boundary. All four banks then contain only FF fill. The last jump in bank 1 and the sample length in bank 3 both exclude the zero. Select a bank to inspect the boundary.</p>
    <div>${bankEnds.map((t) => `<button data-memory="${t.end}"><span>Bank ${t.bank} · ${t.name}</span><code>${t.padding ? '00' : 'FF'} at $${hex(t.end)}</code></button>`).join('')}</div></details>
    <details class="placements"><summary>Playback evidence · ${playbackCheck.distinctPCs.toLocaleString()} instruction addresses</summary>
    <p>Genesis Plus GX ran from reset with joypad input only. Tests covered all eight demos, solo and split-screen gameplay, password entry and the menu option. The trace recorded executed 68000 addresses, data reads, Z80 bank reads and video DMA. These are bounded observations.</p></details>
    <h3>Execution paths</h3>
    <p>The 68000 graph follows ${code.reached.size.toLocaleString()} of ${code.lines.size.toLocaleString()} instructions from the cartridge vectors. Four addresses pushed onto the stack resolve the remaining return paths. The return to $003494 connects 121 split-screen instructions.</p>
    <details class="placements"><summary>Indirect jumps · ${code.dispatch.length} sites · ${code.dispatch.flatMap((d) => d.targets).length} entries</summary><div>${code.dispatch
      .sort((a, b) => a.start - b.start)
      .map(
        (t) =>
          `<button data-memory="${t.start}"><span>${t.label} · ${t.targets.length}</span><code>$${hex(t.start)}</code></button>`,
      )
      .join('')}</div></details>
    <details class="placements"><summary>Stack continuations · 4 pushed addresses</summary><div>${[...code.slots].map(([p, t]) => `<button data-memory="${p}"><span>$${hex(p)} · ${t.from.length} return sites</span><code>→ $${hex(t.target)}</code></button>`).join('')}</div></details>
    <details class="placements"><summary>Outside the vector graph · ${code.lines.size - code.reached.size} instructions</summary>
    <p>Two analyses agree even when every call is allowed to return and both outcomes of every conditional branch are included. No vector or modeled transfer enters these 24 ranges. This assumes correct decoding, valid table indices, known interrupt handlers and intact returns. Select a range for its entry evidence.</p>
    <div>${code.detached.map((t) => `<button data-memory="${t.start}"><span>${t.label}</span><code>$${hex(t.start)} – $${hex(t.end - 1)}</code></button>`).join('')}</div></details>
    <details class="placements"><summary>Expansion port · external level input</summary>
    <p>A fifth menu pointer sits beyond the ordinary selection limit of three. Its receiver accepts a $4D marker, a length and a level. The game reads a 48-byte descriptor at RAM $FF9200 and a layout at $FF9230. Both come from the input device.</p>
    <div>${[
      [0x680, 'Menu dispatch'],
      [0x137a, 'Expansion port probe'],
      [0x13b8, 'Level receiver'],
      [0x5232, 'Select descriptor'],
      [0xc692, 'Select layout'],
    ]
      .map(([p, l]) => `<button data-memory="${p}"><span>${l}</span><code>$${hex(p)}</code></button>`)
      .join('')}</div></details>
    <h3>Sound driver</h3>
    <p>The playback sweep observed 15,154 event starts across 25 tracks and 254 effects. It included 92 seconds per track, extended to 238 seconds for tracks 13 and 15, and 2.9 seconds per effect. Missing reads are evidence for further research.</p>
    <details class="placements"><summary>Z80 command handlers · ${sound.dispatch.length} entries</summary>
    <p>FM and PSG each dispatch commands $D8–$FF through a table of 40 addresses. Select a handler to inspect its original bytes. The disassembly also links each sequence return to its destinations.</p>
    <div>${sound.dispatch.map((d) => `<button data-memory="${d.target}"><span>${d.chip} $${hex(d.opcode, 2)} · RAM $${hex(d.target - 0x12b9c, 4)}</span><code>$${hex(d.target)}</code></button>`).join('')}</div></details>
    <details class="placements"><summary>Sequence returns · ${sequenceReturns.length} sites · ${sequenceReturns.flatMap((e) => e.returns).length} paths</summary>
    <p>The playback trace matched every predicted return path with no extra destinations. A call saves one address. Returning clears it. At these ${fallthroughs.length} sites the same return command can also run without a saved address. It then continues at the following byte.</p>
    <div>${fallthroughs.map((e) => `<button data-memory="${e.start}"><span>Return $${hex(e.start)}</span><code>Next $${hex(e.end)}</code></button>`).join('')}</div></details>
    <details class="placements"><summary>Release traces and default mute</summary><div>${rom.data.Envelopes.filter(
      (a) => a.trace || a.driver,
    )
      .map(
        (a) =>
          `<button data-link="${a.id}"><span>${esc(a.name)}</span><code>$${hex(a.offset)}</code></button>`,
      )
      .join('')}</div></details>
    <details class="placements"><summary>Anomalies · 2 cue operands</summary><div>${[...sound.issues, ...ranges.filter((r) => r.kind === 'Unresolved')].map((t) => `<button data-memory="${t.start}"><span>${esc(t.label)}</span><code>$${hex(t.start)}</code></button>`).join('')}</div></details>
    <div class="compare"><button class="button" data-action="report">${icon(Download, 16)} Inventory JSON</button>
    <button class="button" data-action="listing">${icon(Download, 16)} Disassembly TXT</button></div>
    <h3>Address ranges</h3>
    <select id="rangeFilter" aria-label="Range type"><option value="">All ranges</option>${entries.map(([k]) => `<option>${k}</option>`).join('')}</select>
    <div class="ranges">${ranges.map((r) => `<button data-memory="${r.start}" data-kind="${r.kind}"><code>$${hex(r.start)} – $${hex(r.end - 1)}</code><span>${esc(r.label)}</span>${icon(ArrowRight, 14)}</button>`).join('')}</div></div>`,
  )
  $('#rangeFilter').onchange = (e) => {
    for (const row of $$('.ranges button'))
      row.hidden = !!e.target.value && row.dataset.kind !== e.target.value
  }
}
function exportInventory() {
  const report = inventory(rom)
  download(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    'lemmings-NA-inventory.json',
  )
}
const actions = {
  audit: auditReport,
  report: exportInventory,
  listing: () =>
    download(
      new Blob([listing(rom)], { type: 'text/plain;charset=utf-8' }),
      'lemmings-NA-disassembly.txt',
    ),
  auditreturn: () => {
    auditReport()
    const select = $('#rangeFilter')
    select.value = auditBack.filter
    select.dispatchEvent(new Event('change'))
    $('.ranges').scrollTop = auditBack.scroll
  },
  open: () => $('#file').click(),
  clear: () => change(category),
  grid: () => {
    list = false
    render()
  },
  list: () => {
    list = true
    render()
  },
  close,
  goback: () => inspect(trail.pop()),
  star: (a) => favorite(a.id),
  inspect,
  audition: () => {
    const option = $('#cue').selectedOptions[0]
    const entry = get(option.dataset.id)
    play(entry, true, +option.value)
  },
  play: (a) => play(a),
  next: () => step(1),
  prev: () => step(-1),
  return: () => inspect(selected),
  toggle,
  stop,
  backtrack: () => adjacent(-1),
  forwardtrack: () => adjacent(1),
  replay: () => play(current, true, activeCode, activeOptions),
  mute: () => {
    const v = $('#volume')
    v.value = volume ? 0 : 0.72
    v.oninput()
  },
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('button')
  if (!el) return
  const d = el.dataset
  if (d.cat) change(d.cat)
  if (d.filter !== undefined) {
    group = d.filter
    render()
  }
  if (d.copy) copy(d.copy)
  if (d.memory) memory({ offset: +d.memory })
  if (d.link) {
    if (selected) trail.push(selected)
    inspect(get(d.link))
  }
  if (d.mode)
    play(
      d.mode === 'stock' ? selected.original : selected,
      true,
      d.mode === 'stock' ? selected.original.code : selected.code,
      { full: d.mode === 'full' },
    )
  if (d.solo !== undefined)
    play(selected, true, selected.code, { solo: selected.offset + 5 * Number(d.solo) })
  if (d.play) play(get(d.play))
  if (d.action && Object.hasOwn(actions, d.action))
    actions[d.action](get(el.closest('[data-id]')?.dataset.id))
})
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
  }
})
$('#tools').onchange = (e) => {
  if (e.target.id === 'order') order = e.target.value
  if (e.target.id === 'groups') group = e.target.value
  if (e.target.id === 'style') style = e.target.value
  render()
}
search.oninput = () => {
  query = search.value.trim()
  group = style = order = ''
  render()
}
document.onkeydown = (e) => {
  if (!rom) return
  if (dialog.open) {
    if (e.target.matches('input,select') || $('#bytes')) return
    if (trail.length) return
    if (e.key === 'ArrowRight') step(1)
    if (e.key === 'ArrowLeft') step(-1)
    return
  }
  if (e.key === 'Escape') {
    document.body.classList.remove('menu')
    if (query) {
      search.value = ''
      search.oninput()
    }
    search.blur()
  }
  if (
    (e.key === '/' && e.target !== search) ||
    ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')
  ) {
    e.preventDefault()
    search.focus()
    search.select()
  }
}
$('#open').innerHTML = icon(FolderOpen, 17) + '<span>Open ROM</span>'
$('#open').dataset.action = 'open'
$('#open').title = 'Open ROM'
$('#magnify').innerHTML = icon(Search, 18)
$('#cart').innerHTML = icon(Gamepad2, 24)
$('#hamburger').innerHTML = icon(Menu, 22)
$('#hamburger').onclick = () => document.body.classList.toggle('menu')
$('#shade').onclick = () => document.body.classList.remove('menu')
$('#brand').onclick = () => change('Levels')
$('#system').onclick = $('#romInfo').onclick = () => rom && about()
if (!/Mac/.test(navigator.platform)) $('kbd').textContent = 'Ctrl K'
new ResizeObserver(() => {
  panorama($('#banner canvas'), rom?.data)
}).observe($('#banner'))
let hover
items.onmouseover = (e) => {
  const el = e.target.closest('article')
  if (!el || el.contains(e.relatedTarget) || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return
  const a = get(el.dataset.id),
    canvas = el.querySelector('canvas')
  if (a.frames > 1 && canvas) {
    let n = 0
    clearInterval(hover)
    hover = setInterval(() => canvasOf(a.draw(++n), canvas), 130)
  }
}
items.onmouseout = (e) => {
  const el = e.target.closest('article')
  if (!el || el.contains(e.relatedTarget)) return
  clearInterval(hover)
  const a = get(el.dataset.id),
    canvas = el.querySelector('canvas')
  if (a.frames > 1 && canvas) canvasOf(a.draw(a.initial || 0), canvas)
}
function categoryFromURL() {
  return (
    groups
      .flatMap(([, ...cats]) => cats)
      .find((c) => c.toLowerCase() === location.hash.slice(1).toLowerCase()) || 'Levels'
  )
}
window.addEventListener('hashchange', () => {
  if (rom) {
    close()
    change(categoryFromURL())
  }
})
async function load(file, name) {
  try {
    const fresh = archive(await file.arrayBuffer())
    const firstLoad = !rom
    stop()
    close()
    rom = fresh
    document.body.classList.remove('welcome')
    filename = name
    $('#romInfo').innerHTML = '<i></i><span>' + esc(name) + '</span>' + icon(ChevronDown, 14)
    canvasOf(rom.data.Graphics[0].draw(), $('#logo'))
    $('link[rel=icon]').href = canvasOf(rom.data.Sprites[0].draw(2)).toDataURL()
    panorama($('#banner canvas'), rom.data)
    change(firstLoad ? categoryFromURL() : 'Levels')
  } catch (e) {
    if (!rom) noROM()
    notice(e.message)
  }
}
function noROM() {
  document.body.classList.add('welcome')
  $('h1').textContent = 'Lemmings'
  panorama($('#banner canvas'))
  $('#banner p').textContent = 'Asset Explorer  ·  Sega Genesis'
  $('#empty').innerHTML = `<h2>Explore your cartridge</h2>
  <p>Browse levels, inspect sprites and listen to music from the North American Genesis release.</p>
  <button data-action="open" class="button">${icon(FolderOpen, 19)} Open ROM</button>
  <p>or drop a ROM anywhere on this page</p>
  <small>GM T-15063 -00 · 1 MiB · CRC32 F015C2AD</small>
  <footer>Your file stays in this browser. <a href="https://github.com/VorticonCmdr/re-genesis-lemmings">Source &amp; licenses</a></footer>`
}
$('#file').onchange = (e) => {
  const f = e.target.files[0]
  if (f) load(f, f.name)
  e.target.value = ''
}
document.ondragover = (e) => e.preventDefault()
document.ondrop = (e) => {
  e.preventDefault()
  const f = e.dataTransfer.files[0]
  if (f) load(f, f.name)
}
const first = Object.keys(files).find((key) => key.includes('Lemmings (NA)')) || Object.keys(files)[0]
if (first)
  fetch(files[first])
    .then((r) => load(r, first.split('/').pop()))
    .catch(noROM)
else noROM()
