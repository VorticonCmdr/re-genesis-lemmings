import { startSound } from './sound.js'
import wasm from './player.wasm?url'
let player
self.onmessage = async ({ data }) => {
  try {
    if (data.rom) {
      const bytes = await fetch(wasm).then((r) => r.arrayBuffer())
      player = (await WebAssembly.instantiate(bytes)).instance.exports
      startSound(player, data.rom, data)
    }
    for (let i = 0; i < data.chunks; i++) {
      const samples = new Float32Array(player.memory.buffer, player.render(4096), 8192).slice()
      self.postMessage({ samples }, [samples.buffer])
    }
  } catch (e) {
    self.postMessage({ error: e.message })
  }
}
