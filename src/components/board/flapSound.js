// 札がめくれる音（短い雑音をその場で作る）。ボタンで入れたときだけ鳴らす
let context = null
let on = false
let last = 0

export function setFlapSound(value) {
  on = value
  if (!on) return
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!Audio) return
  context ||= new Audio()
  context.resume()
}

export function flapClick() {
  // 何枚も同時にめくれるので、まとめて1回にする
  if (!on || !context || context.currentTime - last < 0.012) return
  last = context.currentTime
  const length = Math.floor(context.sampleRate * 0.018)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4 * 0.12
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start()
}
