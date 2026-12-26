// 運転会の時計（全員共通のダイヤ時刻）の計算。画面にも Firebase にも依存しない
//
// clock = { state: "ready" | "running" | "ended", diaSec, at }
// - diaSec: at（サーバーの時刻、ミリ秒）の時点のダイヤ時刻（秒）
// - running のときだけ、at からの経過を足して進む。時刻合わせは diaSec と at を書き直すだけ
// - 時計の種類は meta.clockMode。"real" は現実の時刻（日本時間）そのもの、それ以外は上のダイヤ時刻
// - 1日の区切りは 4:00（0:00〜3:59 は 24:00〜27:59 として持つ）
import { DAY_LENGTH, DAY_START, timeToSec } from "../utils/diagramCalc.js"

export const MAX_DIA_SEC = DAY_LENGTH * 2

// ダイヤの時刻 → 4:00 始まりの秒。読めなければ -1
export function daySec(value) {
  const sec = timeToSec(value)
  if (sec < 0) return -1
  return sec < DAY_START ? sec + DAY_LENGTH : sec
}

// 運転会の時間帯（start〜end）に近いほうの日として数える（23:00〜5:00 の運転会の 4:30 は 28:30）
export function alignToWindow(sec, window) {
  const start = Number(window?.diaStart)
  const end = Number(window?.diaEnd)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return sec
  const distance = value => Math.max(start - value, value - end, 0)
  return distance(sec + DAY_LENGTH) < distance(sec) ? sec + DAY_LENGTH : sec
}

const JST_OFFSET = 9 * 3600

// 現実の時刻（日本時間）。端末のタイムゾーンには左右されない
function realSecAt(serverNow, meta) {
  const sec = (serverNow / 1000 + JST_OFFSET) % DAY_LENGTH
  return alignToWindow(sec < DAY_START ? sec + DAY_LENGTH : sec, meta)
}

export function isRealClock(meta) {
  return meta?.clockMode === "real"
}

// 今の運転会の時刻（秒）。時計がなければ null
export function diaSecAt(clock, serverNow, meta = null) {
  if (clock && isRealClock(meta)) return realSecAt(serverNow, meta)
  const base = Number(clock?.diaSec)
  if (!clock || !Number.isFinite(base)) return null
  if (clock.state !== "running") return base
  // 端末の時計のずれで開始直後に戻って見えないよう、経過は 0 以上にする
  return base + Math.max(0, (serverNow - Number(clock.at || 0)) / 1000)
}

export function clampDia(sec) {
  return Math.min(MAX_DIA_SEC, Math.max(0, Math.round(sec)))
}

// "7:05:30"（24時以降は 0時台で表示）
export function formatDia(sec, withSeconds = true) {
  if (!Number.isFinite(sec)) return "--:--"
  const s = ((Math.floor(sec) % DAY_LENGTH) + DAY_LENGTH) % DAY_LENGTH
  const two = value => String(value).padStart(2, "0")
  const base = `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}`
  return withSeconds ? `${base}:${two(s % 60)}` : base
}

// <input type="time"> の値
export function toTimeValue(sec) {
  return formatDia(sec, true).padStart(8, "0")
}

// 1本の列車の最初と最後の時刻（4:00 をまたぐ列車も続きとして数える）
export function trainRange(train) {
  let first = null
  let prev = null
  for (const row of Array.isArray(train?.stations) ? train.stations : []) {
    for (const value of [row?.arrival, row?.departure, row?.single]) {
      let sec = daySec(value)
      if (sec < 0) continue
      while (prev !== null && sec < prev - DAY_LENGTH / 2) sec += DAY_LENGTH
      if (first === null) first = sec
      prev = prev === null ? sec : Math.max(prev, sec)
    }
  }
  return first === null ? null : { start: first, end: prev }
}

// ダイヤ全体の最初の列車から最後の列車まで
export function trainsRange(trains) {
  let start = Infinity
  let end = -Infinity
  for (const train of trains || []) {
    const range = trainRange(train)
    if (!range) continue
    start = Math.min(start, range.start)
    end = Math.max(end, range.end)
  }
  return Number.isFinite(start) ? { start, end } : null
}

// 運転会の時間帯の初期値。最初の列車の5分前（5分単位）から、最後の列車が着く分まで
export function defaultWindow(trains) {
  const range = trainsRange(trains)
  if (!range) return null
  return {
    start: Math.max(0, Math.floor((range.start - 300) / 300) * 300),
    end: Math.ceil(range.end / 60) * 60,
  }
}

export function formatSpan(sec) {
  const minutes = Math.max(0, Math.round(sec / 60))
  const hours = Math.floor(minutes / 60)
  if (!hours) return `${minutes}分`
  return minutes % 60 ? `${hours}時間${minutes % 60}分` : `${hours}時間`
}

// 開始予定（実際の日時）
export function formatPlanned(value) {
  return value
    ? new Date(value).toLocaleString("ja-JP", { month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" })
    : "日時未定"
}
