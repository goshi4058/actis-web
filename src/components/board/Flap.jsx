import { useEffect, useRef } from "react"
import { flipPath } from "../../utils/flapDeck"
import { flapClick } from "./flapSound"
import "./Flap.css"

const HALF_MS = 42

function makeHalf(side) {
  const half = document.createElement("span")
  half.className = `flap-half ${side}`
  const text = document.createElement("span")
  text.className = "flap-text"
  half.append(text)
  return half
}

// 札より長い文字は横に縮める
function fitText(half, box) {
  const inner = half.firstChild
  inner.style.transform = ""
  const room = box.clientWidth - 6
  const width = inner.offsetWidth
  if (width > room && room > 0) inner.style.transform = `translateX(-50%) scaleX(${room / width})`
}

/**
 * パタパタの札1つ。value が変わると、deck の順に札をめくって value で止まる。
 * labels: 札に書く文字 { [札]: 文字 }（なければ札の名前のまま）
 * styles: 札ごとの色 { [札]: { color, backgroundColor } }
 */
export default function Flap({ value, deck, labels, styles, className = "" }) {
  const root = useRef(null)
  const state = useRef(null)
  const text = String(value ?? "")

  // 札の上半分・下半分は React の外で作る（めくるたびに描き直さないように）
  useEffect(() => {
    const box = root.current
    const upper = makeHalf("up")
    const lower = makeHalf("down")
    box.append(upper, lower)
    const current = { upper, lower, shown: "", run: 0, styles: undefined }
    state.current = current
    // 画面の幅が変わったら縮め直す
    const observer = new ResizeObserver(() => { fitText(upper, box); fitText(lower, box) })
    observer.observe(box)
    return () => {
      observer.disconnect()
      current.run = -1
      box.replaceChildren()
      state.current = null
    }
  }, [])

  useEffect(() => {
    const current = state.current
    const box = root.current
    if (!current || !box) return
    const run = ++current.run
    const paint = (half, label) => {
      const inner = half.firstChild
      inner.textContent = labels?.[label] ?? label
      half.style.color = styles?.[label]?.color || ""
      half.style.backgroundColor = styles?.[label]?.backgroundColor || ""
      fitText(half, box)
    }
    const settle = label => {
      box.querySelectorAll(".flap-half.turning").forEach(half => half.remove())
      current.shown = label
      paint(current.upper, label)
      paint(current.lower, label)
    }
    // 途中で行き先が変わったときは、いまの札で止めてから次へ
    settle(current.shown)

    if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) {
      settle(text)
      return
    }
    const turn = async () => {
      for (const next of flipPath(deck, current.shown, text)) {
        const front = makeHalf("up turning")
        const back = makeHalf("down turning")
        box.append(front, back)
        paint(front, current.shown)
        paint(back, next)
        back.style.transform = "rotateX(90deg)"
        paint(current.upper, next)
        await front.animate([{ transform: "rotateX(0)" }, { transform: "rotateX(-90deg)" }], { duration: HALF_MS, easing: "ease-in", fill: "forwards" }).finished
        if (current.run !== run) return
        await back.animate([{ transform: "rotateX(90deg)" }, { transform: "rotateX(0)" }], { duration: HALF_MS, easing: "ease-out", fill: "forwards" }).finished
        if (current.run !== run) return
        settle(next)
        flapClick()
      }
    }
    turn().catch(() => { if (current.run === run) settle(text) })
  }, [text, deck, labels, styles])

  return <span ref={root} className={`flap ${className}`} role="img" aria-label={(labels?.[text] ?? text) || "空欄"} />
}
