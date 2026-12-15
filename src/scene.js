export function canvasOf(pic, el = document.createElement('canvas')) {
  el.width = pic.width
  el.height = pic.height
  el.getContext('2d').putImageData(new ImageData(pic.pixels, pic.width, pic.height), 0, 0)
  return el
}
// Decorative landscape. Place the decoded lemmings on a pixel grid.
export function panorama(el, assets) {
  const c = el.getContext('2d'),
    h = 72,
    w = Math.round((el.clientWidth * h) / el.clientHeight)
  if (!w || !isFinite(w)) return
  el.width = w
  el.height = h
  c.imageSmoothingEnabled = false
  let seed = 341
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function rect(color, x, y, a = 1, b = 1) {
    c.fillStyle = color
    c.fillRect(Math.floor(x), Math.floor(y), a, b)
  }
  function gradient(stops) {
    const g = c.createLinearGradient(0, 0, 0, h)
    stops.forEach((v, i) => g.addColorStop(i / (stops.length - 1), v))
    rect(g, 0, 0, w, h)
  }
  gradient(['#172050', '#383985', '#765cca', '#ed87aa', '#fec98b'])
  for (let i = 0; i < w * 0.37; i++) {
    const x = rand() * w,
      y = rand() * 44
    rect('#c7cdff', x, y)
    if (rand() < 0.09) {
      rect('#fbedff', x - 1, y, 3)
      rect('#fcf9ff', x, y - 1, 1, 3)
    }
  }
  const moon = assets ? w - Math.min(w > 248 ? 239 : 100, Math.round(w * 0.55)) : Math.round(w * 0.78)
  for (let i = -11; i < 12; i++) {
    const r = Math.round(Math.sqrt(121 - i * i))
    rect('#ffe5bd', moon - r, 24 + i, r * 2)
    if (i < -2 || i > 6) rect('#fff5cc', moon - r, 24 + i, r * 2 - 2)
  }
  for (let i = 0; i < 31; i++) {
    let x = rand() * w,
      y = 26 + rand() * 22
    for (let j = 0; j < 5; j++)
      rect(j < 2 ? '#ee94b7' : '#ba76bd', x + rand() * 16, y + rand() * 4, Math.floor(4 + rand() * 20))
  }
  function mountains(x0, y0, height, start, end, snow) {
    const half = Math.floor(height * 1.6)
    for (let x = -half; x <= half; x++) {
      const off = Math.abs(x),
        a = Math.floor(y0 + off * 0.62 + 2 * Math.sin(x * 0.23) + rand() * 1.5)
      rect(x > 0 ? end : start, x0 + x, a, 1, h - a)
      if (off < height * 0.42)
        rect(snow, x0 + x, a, 1, Math.floor(1 + rand() * 2 + Math.max(0, 6 - off * 0.4)))
      if (x < 0)
        for (let y = a + 2; y < h; y++)
          if (Math.sin((x + y * 0.6) * 0.43 + y * 0.06) + rand() * 0.65 > 0.95) rect(end, x0 + x, y)
    }
  }
  for (let x = w; x > 0; x -= 40) mountains(x, 36 + rand() * 14, 30, '#9b69b2', '#7255a6', '#f2a0bc')
  for (let x = w + 25; x > 0; x -= 56)
    mountains(x, 38 + rand() * 14, 39, '#534997', '#373774', '#a677cc')
  for (let x = w + 15; x > 0; x -= 45) mountains(x, 50 + rand() * 9, 30, '#313064', '#252651', '#554c97')
  for (let x = 0; x < w; x++) {
    const yy = Math.round(62 + Math.sin(x * 0.05) * 5 + rand() * 2)
    rect('#171c40', x, yy, 1, 19)
    if (rand() < 0.18) {
      const t = Math.floor(rand() * 10)
      for (let j = 0; j < t; j++) rect('#171c40', x - (j >> 2), yy - t + j, 1 + 2 * (j >> 2))
    }
  }
  const edge = w - Math.min(Math.floor(w * 0.33), 148)
  // A stepped cliff with grass, loose stone and trailing vines
  for (let y = 42; y < h; y++) {
    const x0 = edge + (y > 48 ? 4 : 0) + Math.floor(Math.sin(y * 0.5) * 2) + (y > 60 ? 4 : 0)
    for (let x = x0; x < w; x++) {
      let k = Math.floor(
        Math.sin(x * 0.74 + y * 0.35) * 0.8 + Math.cos(y * 0.55 - x * 0.2) + rand() * 1.6 + 1.6,
      )
      if (y > 54) k--
      rect(['#141328', '#231b36', '#3e2844', '#643956', '#87495b', '#b86a62'][Math.max(0, k)], x, y)
    }
  }
  for (let x = edge - 2; x < w; x++) {
    const y = 41 + Math.floor(rand() * 2),
      deep = 2 + Math.floor(rand() * 5)
    rect('#153736', x, y, 1, deep + 3)
    rect(rand() > 0.4 ? '#19744c' : '#17604a', x, y, 1, deep + 1)
    rect(rand() > 0.5 ? '#56b441' : '#37974b', x, y, 1, 2 + Math.floor(rand() * 3))
    rect(rand() > 0.5 ? '#c5ed54' : '#8cdc49', x, y, 1, 2)
    if (rand() < 0.2) rect('#83cf46', x, y - 2, 1, 2)
    if (rand() < 0.07) {
      rect('#197344', x, y + 3, 1, 12)
      rect('#419346', x - 1, y + 7, 2, 2)
      rect('#2e9d51', x + 1, y + 12, 1, 2)
    }
  }
  const sprite = (s, f, x, y, scale) => {
    if (!assets) return
    const a = canvasOf(assets.Sprites[s].draw(f))
    c.drawImage(a, x, y, a.width * scale, a.height * scale)
  }
  for (let i = 0; i < 4; i++)
    if (edge + 24 + i * 33 < w) sprite(1, [2, 6, 3, 7][i], edge + 6 + i * 33, 22, 2)
  if (w > 248) sprite(23, 5, edge - 51, 6, 2)
  const fade = c.createLinearGradient(0, 0, w, 0)
  fade.addColorStop(0, '#1b2032')
  fade.addColorStop(0.21, '#1b2032f6')
  fade.addColorStop(0.45, '#191e3577')
  fade.addColorStop(0.68, '#13152b00')
  rect(fade, 0, 0, w, h)
}
