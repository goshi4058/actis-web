// TrACTIS: 設定ファイル（.actis.json）の読み書き
//
// 形式（claude/oud-supplement-tool.md の「設定ファイル」）:
//   { v: 1, f: 元のファイル名, h: 元の .oud のハッシュ, s: 駅の配線 }
//   s = 駅順の配列。各駅 [駅名, [[番線名, 向き, 種類, 容量], ...]]
//     向き 0=下り・1=上り・2=上下兼用、種類 0=ホーム・1=留置線（省略時ホーム）、容量は留置線の編成数
// テスト版では駅の配線（s）だけを書き出す。番線の割り当て（d）などは後の段階で足す。

import { TRACK_KIND } from "./trackProposal.js"

export const SETTINGS_VERSION = 1

export function settingsFileName(oudFileName) {
  const base = String(oudFileName || "dia").replace(/\.(oud2?|txt)$/i, "")
  return `${base}.actis.json`
}

export function buildSettings({ fileName, hash, stations }) {
  return {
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
