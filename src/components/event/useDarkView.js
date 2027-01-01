import { useState } from "react"

// 乗務員画面と TID の地の色（ふだんは白）。見る人の端末に保存
const KEY = "actis.event.dark"

export function useDarkView() {
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem(KEY) === "1" } catch { return false }
  })
  const toggle = () => {
    setDark(!dark)
    try { localStorage.setItem(KEY, dark ? "0" : "1") } catch { /* 保存できない環境では、この画面の間だけ */ }
  }
  return [dark, toggle]
}
