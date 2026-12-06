// TrACTIS: 設定ファイル（.actis.json）の読み書き
//
// 形式（claude/oud-supplement-tool.md の「設定ファイル」）:
//   { v: 1, f: 元のファイル名, h: 元の .oud のハッシュ, s: 駅の配線, d: ダイヤごと }
//   s = 駅順の配列。各駅 [駅名, [[番線名, 向き, 種類, 容量], ...]]
//     向き 0=下り・1=上り・2=上下兼用、種類 0=ホーム・1=留置線（省略時ホーム）、容量は留置線の編成数
//   d = [{ n: ダイヤ名, t: 列車ごと, o: 運用 }]
//     t = [方向, 列車番号, "駅ごとの番線", "駅ごとの秒"]
//       列車番号が空の列車は "@始発駅の番号/始発時刻"、同じダイヤに同じ番号があれば2本目から "#2" を付ける
//       駅ごとの番線: 駅順（下り方向）にカンマ区切りで、その駅の番線リストの何番目か（空欄＝止まらない・未設定）
//       駅ごとの秒: 駅順にカンマ区切りで "元の着時刻±ずれ/元の発時刻±ずれ"（例 "0547+15/0552-10"、空欄＝調整なし）
//         元の時刻（分まで）も持つので、.oud 側で時刻が変わっていたら当てはめずに報告できる
//     o = [運番, [列車 "方向:列車番号" | 入換 "x:駅/発/着/出る線/入る線/回送番号", ...]]
//       入換の発・着は秒（3:00 より前は翌日として 24 時間を足した値）、回送番号は encodeURIComponent

import { TRACK_KIND } from "./trackProposal.js"
import { hhmm, findTrain, trainsOf } from "./trainModel.js"
import { newOpId } from "./operations.js"

export const SETTINGS_VERSION = 1

export function settingsFileName(oudFileName) {
  const base = String(oudFileName || "dia").replace(/\.(oud2?|txt)$/i, "")
  return `${base}.actis.json`
}

function encodeSeconds(train, adjust) {
  if (!adjust) return ""
  const byStation = new Map(train.points.map(point => [point.station, point]))
  const parts = []
  let any = false
  const count = Math.max(...train.points.map(point => point.station)) + 1
  for (let station = 0; station < count; station++) {
    const delta = adjust[station]
    const point = byStation.get(station)
    const da = Number(delta?.[0]) || 0
    const dd = Number(delta?.[1]) || 0
    if (!point || (!da && !dd)) { parts.push(""); continue }
    any = true
    const side = (time, value) => (value && time !== null ? `${hhmm(time)}${value > 0 ? "+" : ""}${value}` : "")
    parts.push(`${side(point.arr, da)}/${side(point.dep, dd)}`)
  }
  while (parts.length && parts[parts.length - 1] === "") parts.pop()
  return any ? parts.join(",") : ""
}

function encodeTracks(train, tracks) {
  if (!tracks) return ""
  const count = Math.max(...train.points.map(point => point.station)) + 1
  const parts = []
  for (let station = 0; station < count; station++) {
    const value = tracks[station]
    parts.push(value === undefined || value === null ? "" : String(value))
  }
  while (parts.length && parts[parts.length - 1] === "") parts.pop()
  return parts.join(",")
}

function encodeItem(item) {
  if (item.t === "r") return item.key
  const time = value => (value === null || value === undefined ? "" : String(Math.round(value)))
  const track = value => (value === null || value === undefined ? "" : String(value))
  return `x:${item.station}/${time(item.dep)}/${time(item.arr)}/${track(item.from)}/${track(item.to)}/${encodeURIComponent(item.num || "")}`
}

/**
 * @param model 秒の調整前のモデル（元の時刻を書くため）
 * @param work { seconds, assign, ops }（ダイヤ番号ごと）
 * @param diagrams [{ index, name }]
 */
export function buildSettings({ fileName, hash, stations, model = null, work = null, diagrams = [] }) {
  const settings = {
    v: SETTINGS_VERSION,
    f: fileName || "",
    h: hash || "",
    s: stations.map(station => [
      station.name,
      station.tracks.map(track => {
        const entry = [String(track.name), Number(track.dir) || 0]
        if (track.kind === TRACK_KIND.stabling) entry.push(TRACK_KIND.stabling, Math.max(1, Number(track.capacity) || 1))
        return entry
      }),
    ]),
  }
  if (model && work) {
    const d = []
    for (const diagram of diagrams) {
      const dia = diagram.index
      const seconds = work.seconds?.[dia] || {}
      const assign = work.assign?.[dia] || {}
      const ops = work.ops?.[dia] || []
      const t = []
      for (const train of trainsOf(model, dia)) {
        const trackText = encodeTracks(train, assign[train.key])
        const secondText = encodeSeconds(train, seconds[train.key])
        if (!trackText && !secondText) continue
        const id = train.key.slice(train.key.indexOf(":") + 1)
        const entry = [train.dir, id, trackText]
        if (secondText) entry.push(secondText)
        t.push(entry)
      }
      const o = ops.map(op => [op.no, op.items.map(encodeItem)])
      if (t.length || o.length) d.push({ n: diagram.name, t, o })
    }
    if (d.length) settings.d = d
  }
  return settings
}

export function downloadSettings(settings, fileName) {
  const blob = new Blob([JSON.stringify(settings)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function parseSettingsText(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error("設定ファイルを JSON として読めませんでした")
  }
  if (!data || typeof data !== "object" || !Array.isArray(data.s)) {
    throw new Error("TrACTIS の設定ファイルではないようです（駅の配線 s がありません）")
  }
  if (Number(data.v) > SETTINGS_VERSION) {
    throw new Error(`新しい形式（v${data.v}）の設定ファイルです。このテスト版は v${SETTINGS_VERSION} まで読めます`)
  }
  return data
}

/**
 * 設定ファイルの駅の配線を、読み込んだダイヤの駅に当てはめる。
 * 駅は「何番目の駅か＋駅名」で照合する。当てはまらなかった駅は報告する（黙って捨てない）。
 */
export function applySettings(settings, stations) {
  const applied = []
  const missing = []
  const next = stations.map(station => ({ ...station }))
  settings.s.forEach((entry, index) => {
    const [name, tracks] = Array.isArray(entry) ? entry : []
    const target = next[index] && next[index].name === name
      ? next[index]
      : next.find(station => station.name === name)
    if (!target || !Array.isArray(tracks)) {
      missing.push(name || `${index + 1}番目の駅`)
      return
    }
    target.tracks = tracks.map(([trackName, dir, kind, capacity]) => ({
      name: String(trackName ?? ""),
      dir: Number(dir) || 0,
      kind: Number(kind) === TRACK_KIND.stabling ? TRACK_KIND.stabling : TRACK_KIND.platform,
      capacity: Number(kind) === TRACK_KIND.stabling ? Math.max(1, Number(capacity) || 1) : undefined,
      note: "",
    }))
    target.status = "confirmed"
    applied.push(target.name)
  })
  return { stations: next, applied, missing }
}

function parseSecondPart(text) {
  const match = String(text || "").match(/^(\d{3,4})([+-]\d+)$/)
  if (!match) return null
  return { time: match[1].padStart(4, "0"), delta: Number(match[2]) }
}

function decodeItem(text) {
  const value = String(text || "")
  if (!value.startsWith("x:")) return { t: "r", key: value }
  const [station, dep, arr, from, to, num] = value.slice(2).split("/")
  const number = part => (part === "" || part === undefined ? null : Number(part))
  return {
    t: "x",
    station: Number(station) || 0,
    dep: number(dep),
    arr: number(arr),
    from: number(from),
    to: number(to),
    num: (() => { try { return decodeURIComponent(num || "") } catch { return num || "" } })(),
  }
}

/**
 * 設定ファイルのダイヤごとの内容（秒・番線・運用）を、読み込んだダイヤに当てはめる。
 * 当てはまらなかった列車や、元の時刻が変わっていた秒は報告する。
 * @param model 秒の調整前のモデル
 */
export function applyDiaSettings(settings, model, diagrams) {
  const work = { seconds: {}, assign: {}, manual: {}, ops: {}, planned: {} }
  const report = { dias: [], missingDias: [], missingTrains: [], changedTimes: [], missingOpTrains: [] }
  if (!Array.isArray(settings?.d)) return { work, report }
  settings.d.forEach((entry, index) => {
    const diagram = diagrams.find(item => item.name === entry?.n) || (diagrams[index] && !settings.d.some(other => other?.n === diagrams[index].name) ? diagrams[index] : null)
    if (!diagram) {
      report.missingDias.push(entry?.n || `${index + 1}番目のダイヤ`)
      return
    }
    const dia = diagram.index
    const seconds = {}
    const assign = {}
    const manual = {}
    for (const row of Array.isArray(entry.t) ? entry.t : []) {
      const [dir, id, trackText, secondText] = row
      const key = `${Number(dir) || 0}:${id}`
      const train = findTrain(model, dia, key)
      if (!train) {
        report.missingTrains.push(`${diagram.name} ${Number(dir) ? "上り" : "下り"} ${String(id).startsWith("@") ? "番号なし" : id}`)
        continue
      }
      const stationsOfTrain = new Set(train.points.map(point => point.station))
      String(trackText || "").split(",").forEach((value, station) => {
        if (value === "" || !stationsOfTrain.has(station)) return
        if (!assign[key]) assign[key] = {}
        assign[key][station] = Number(value)
        manual[`${key}|${station}`] = true
      })
      String(secondText || "").split(",").forEach((value, station) => {
        if (!value) return
        const point = train.points.find(item => item.station === station)
        if (!point) return
        const [arrText, depText] = value.split("/")
        const result = [0, 0]
        let changed = false
        const arrPart = parseSecondPart(arrText)
        const depPart = parseSecondPart(depText)
        if (arrPart) {
          if (point.arr !== null && hhmm(point.arr) === arrPart.time) result[0] = arrPart.delta
          else changed = true
        }
        if (depPart) {
          if (point.dep !== null && hhmm(point.dep) === depPart.time) result[1] = depPart.delta
          else changed = true
        }
        if (changed) report.changedTimes.push(`${diagram.name} ${train.label}（駅 ${station + 1}）`)
        if (result[0] || result[1]) {
          if (!seconds[key]) seconds[key] = {}
          seconds[key][station] = result
        }
      })
    }
    const ops = []
    for (const row of Array.isArray(entry.o) ? entry.o : []) {
      const [no, items] = row
      const decoded = (Array.isArray(items) ? items : []).map(decodeItem).filter(item => {
        if (item.t !== "r") return true
        if (findTrain(model, dia, item.key)) return true
        report.missingOpTrains.push(`${diagram.name} 運用 ${no}: ${item.key}`)
        return false
      })
      if (decoded.some(item => item.t === "r")) ops.push({ id: newOpId(), no: String(no ?? ""), items: decoded })
    }
    work.seconds[dia] = seconds
    work.assign[dia] = assign
    work.manual[dia] = manual
    if (ops.length) {
      work.ops[dia] = ops
      work.planned[dia] = true
    }
    report.dias.push(diagram.name)
  })
  return { work, report }
}
