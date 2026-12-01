import { useEffect, useState } from "react"

// スタフの昼／夜間表示。ページ内のすべてのスタフで共有し、次回も同じ表示にする。
const STORAGE_KEY = "actis.staff.night"
const listeners = new Set()

function readStored() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

let current = typeof window === "undefined" ? false : readStored()

function setNight(value) {
  current = value
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0")
  } catch {
    // 保存できない環境では、このページを開いている間だけ有効
  }
  listeners.forEach((listener) => listener(value))
}

export function useStaffNightMode() {
  const [night, setLocal] = useState(current)

  useEffect(() => {
    listeners.add(setLocal)
    return () => listeners.delete(setLocal)
  }, [])

  return [night, () => setNight(!current)]
}
