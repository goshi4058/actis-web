// 防護無線の警報音と通告のチャイム。音は Web Audio で作っている（実際の列車無線の音の録音・再現ではない）。
// ブラウザは、画面を一度押すまで音を鳴らせないので、「乗務を始める」ボタンで unlockSound を呼ぶ
let context = null
let alarm = null

export function unlockSound() {
  try {
    context ||= new (window.AudioContext || window.webkitAudioContext)()
    if (context.state === "suspended") context.resume()
    return true
  } catch {
    return false
  }
}

function beep(at, frequency, length, volume, type = "sine") {
  const oscillator = context.createOscillator(), gain = context.createGain()
  oscillator.type = type
  oscillator.frequency.value = frequency
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(volume, at + 0.01)
  gain.gain.setValueAtTime(volume, at + length - 0.02)
  gain.gain.linearRampToValueAtTime(0, at + length)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(at)
  oscillator.stop(at + length)
  return oscillator
}

export function startAlarm() {
  if (alarm || !unlockSound()) return
  // 1回ずつ鳴らすとタブが裏にあるとき途切れるので、3秒ぶんをまとめて予約する
  const queued = new Set()
  let next = context.currentTime + 0.05
  const fill = () => {
    while (next < context.currentTime + 3) {
      for (const [offset, frequency] of [[0, 1320], [0.16, 990], [0.32, 1320]]) {
        const tone = beep(next + offset, frequency, 0.13, 0.22, "square")
        queued.add(tone)
        tone.onended = () => queued.delete(tone)
      }
      next += 0.62
    }
  }
  fill()
  alarm = { timer: setInterval(fill, 1000), queued }
}

export function stopAlarm() {
  if (!alarm) return
  clearInterval(alarm.timer)
  alarm.queued.forEach(tone => { try { tone.stop() } catch { /* もう終わっている */ } })
  alarm = null
}

export function chime() {
  if (!unlockSound()) return
  const at = context.currentTime + 0.05
  beep(at, 784, 0.22, 0.25)
  beep(at + 0.24, 1047, 0.4, 0.25)
}
