// 神塚電鉄の OUD2 から、平日1日分のダイヤを作る。
//
//   node tools/make-kamizuka-weekday.mjs <元の .oud2> <出力先>
//
// 元のファイルの路線・駅・種別・表示の設定はそのまま使い（織本だけ番線を足す）、
// ダイヤ（Dia.）を作り直す。
//
// 路線（OUD2 の駅の並び）
//   0〜5   空港支線  神塚空港〜磯名（5 は磯名の分岐用の行）
//   6〜31  本線      神塚市〜磯名(10)〜織本(23)〜久野山
//   32〜36 宮之橋支線 織本（32 は織本の分岐用の行）〜宮之橋
//
// 時刻の決め方:
//   1. 系統ごとのパターンで始発駅の発車時刻を並べる
//   2. 快速 → 区間快速 → 各停 → 回送 の順に確定。あとの列車は、先に確定した列車に
//      追いつかれる・追いつく場合、待避できる駅（または始発駅）で待つ
//   3. 終着駅で、着いた順に次の列車へ編成を充てる（足りなければ出区、長く空けば入区）
//      車庫は織本だけ。ほかの終着駅は夜間の留置だけで、昼間は回送で織本と行き来する
//   4. 増結（上りの区間快速・快速に織本で4両）と、折り返しの下りの織本での解結
//   5. 番線を空いているところから割り当てる（重なりがあれば止める）

import { readFileSync, writeFileSync } from "node:fs"

const [, , SRC, OUT] = process.argv
if (!SRC || !OUT) { console.error("使い方: node tools/make-kamizuka-weekday.mjs <元の .oud2> <出力先>"); process.exit(2) }

// ---------------------------------------------------------------- 元のファイル
const srcLines = readFileSync(SRC, "utf8").replace(/^﻿/, "").split(/\r?\n/)
const diaStart = srcLines.indexOf("Dia.")
const tailStart = srcLines.findIndex(line => line.startsWith("KitenJikoku="))
if (diaStart < 0 || tailStart < 0) throw new Error("元のファイルの形が想定と違う")

// 駅の一覧（行ごと）
const ROWS = []
{
  let current = null, inTrack = false, depth = 0
  for (const line of srcLines.slice(0, diaStart)) {
    if (line === "Eki.") { current = { name: "", tracks: [] }; ROWS.push(current); continue }
    if (!current) continue
    if (line === "EkiTrack2Cont.") { depth = 1; continue }
    if (line === "EkiTrack2." && depth) { inTrack = true; continue }
    if (line === ".") { if (inTrack) { inTrack = false; continue } if (depth) { depth = 0; continue } current = null; continue }
    const [key, value] = [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]
    if (key === "Ekimei") current.name = value
    if (key === "TrackRyakusyou" && inTrack) current.tracks.push(value)
    if (key === "DownMain") current.downMain = Number(value)
    if (key === "UpMain") current.upMain = Number(value)
  }
}
if (ROWS.length !== 37) throw new Error(`駅の数が想定と違う: ${ROWS.length}`)

// 織本に番線を足す（1〜6番線・留置1〜2）
const ORIMOTO_TRACKS = [["1番線", "1"], ["2番線", "2"], ["3番線", "3"], ["4番線", "4"], ["5番線", "5"], ["6番線", "6"], ["留置1", "留1"], ["留置2", "留2"], ["留置3", "留3"], ["留置4", "留4"]]
const ISONA_TRACKS = [["1番線", "1"], ["2番線", "2"], ["3番線", "3"], ["4番線", "4"], ["5番線", "5"], ["留置1", "留1"], ["留置2", "留2"]]
// 終着駅には留置線を足す（今ある番線の後ろに）
const EXTRA_TRACKS = { 神塚市: [["留置1", "留1"], ["留置2", "留2"], ["留置3", "留3"], ["留置4", "留4"]], 神塚空港: [["留置1", "留1"], ["留置2", "留2"]], 久野山: [["留置1", "留1"], ["留置2", "留2"]] }
function patchPrefix(lines) {
  const out = []
  let tracks = null, extra = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line === "Eki.") tracks = null
    if (line === "Ekimei=織本") tracks = ORIMOTO_TRACKS
    if (line === "Ekimei=磯名") tracks = ISONA_TRACKS
    const extraName = line.startsWith("Ekimei=") ? line.slice(7) : null
    if (extraName && EXTRA_TRACKS[extraName]) extra = EXTRA_TRACKS[extraName]
    if (line === "Eki.") extra = null
    if (extra && line.startsWith("DiagramTrackOmit=")) { out.push(`${line}${",0".repeat(extra.length)}`); continue }
    if (extra && line === "EkiTrack2Cont.") {
      // 元の番線をそのまま写し、最後に足す
      out.push(line)
      let depth = 1
      while (depth > 0) {
        i++
        if (lines[i] === "EkiTrack2.") depth++
        else if (lines[i] === ".") depth--
        if (depth > 0 || lines[i] !== ".") out.push(lines[i])
        else {
          for (const [name, short] of extra) out.push("EkiTrack2.", `TrackName=${name}`, `TrackRyakusyou=${short}`, ".")
          out.push(".")
        }
      }
      continue
    }
    if (tracks && line.startsWith("DiagramTrackOmit=")) { out.push(`DiagramTrackOmit=${tracks.map(() => 0).join(",")}`); continue }
    if (tracks && line === "EkiTrack2Cont.") {
      out.push(line)
      for (const [name, short] of tracks) out.push("EkiTrack2.", `TrackName=${name}`, `TrackRyakusyou=${short}`, ".")
      out.push(".")
      // 元の番線の定義を読み飛ばす
      let depth = 1
      while (depth > 0) {
        i++
        if (lines[i] === "EkiTrack2.") depth++
        else if (lines[i] === ".") depth--
      }
      continue
    }
    out.push(line)
  }
  return out
}
for (const r of [23, 32]) ROWS[r].tracks = ORIMOTO_TRACKS.map(t => t[1])
for (const r of [5, 10]) ROWS[r].tracks = ISONA_TRACKS.map(t => t[1])
for (const row of ROWS) if (EXTRA_TRACKS[row.name]) row.tracks.push(...EXTRA_TRACKS[row.name].map(t => t[1]))

// ---------------------------------------------------------------- 路線の形
const ISONA = 10, ORIMOTO = 23, CITY = 6, KUNOYAMA = 31, AIRPORT = 0, MIYA = 36, DAIGAKU = 22
const phys = row => (row === 5 ? ISONA : row === 32 ? ORIMOTO : row)
const nameOf = p => ROWS[p].name

// 各停の駅間の時分（秒）。キーは「若い方の行」。通過する駅の前後はそれぞれ15秒短い
const SEG = {
  0: 200, 1: 140, 2: 140, 3: 130, 4: 110,
  6: 90, 7: 110, 8: 100, 9: 130, 10: 100, 11: 80, 12: 110, 13: 110, 14: 100, 15: 120, 16: 120,
  17: 120, 18: 110, 19: 120, 20: 100, 21: 100, 22: 130, 23: 170, 24: 140, 25: 90,
  26: 100, 27: 120, 28: 160, 29: 160, 30: 130,
  32: 240, 33: 110, 34: 160, 35: 150,
}
const PASS_SAVE = 15
const HEADWAY = 120
const MAJOR = new Set([ISONA, 14, 17, ORIMOTO, 26]) // 途中で着・発の両方を書く駅（待避もここ）
const HOLD = new Set([ISONA, 17, ORIMOTO, 26]) // 萱上は中線が上下共用なので待避に使わない

// 経路（駅の並び）。node = { arr: 着く行, dep: 出る行, p: 駅 }
function route(from, to) {
  const nodes = []
  const main = (a, b) => { const step = a <= b ? 1 : -1; for (let r = a; r !== b + step; r += step) nodes.push({ arr: r, dep: r, p: r }) }
  const isAir = p => p <= 4
  const isMiya = p => p >= 33
  if (isMiya(from) || isMiya(to) || (from === ORIMOTO && isMiya(to)) || (to === ORIMOTO && isMiya(from))) {
    const a = from === ORIMOTO ? 32 : from, b = to === ORIMOTO ? 32 : to
    const step = a <= b ? 1 : -1
    for (let r = a; r !== b + step; r += step) nodes.push({ arr: r, dep: r, p: phys(r) })
  } else if (isAir(from) && isAir(to)) main(from, to)
  else if (isAir(from) && to === ISONA) { for (let r = from; r <= 5; r++) nodes.push({ arr: r, dep: r, p: phys(r) }) }
  else if (from === ISONA && isAir(to)) { for (let r = 5; r >= to; r--) nodes.push({ arr: r, dep: r, p: phys(r) }) }
  else if (isAir(from)) {
    for (let r = from; r <= 4; r++) nodes.push({ arr: r, dep: r, p: r })
    nodes.push({ arr: 5, dep: 10, p: ISONA })
    for (let r = 11; r <= to; r++) nodes.push({ arr: r, dep: r, p: r })
  } else if (isAir(to)) {
    for (let r = from; r >= 11; r--) nodes.push({ arr: r, dep: r, p: r })
    nodes.push({ arr: 10, dep: 5, p: ISONA })
    for (let r = 4; r >= to; r--) nodes.push({ arr: r, dep: r, p: r })
  } else main(from, to)
  return nodes
}
const segKey = (a, b) => Math.min(a.dep, b.arr)

// ---------------------------------------------------------------- 種別・系統
// 元のファイルの種別: 0 各駅停車, 1 区間快速, 2 快速, 3 回送
const TYPE_INDEX = { 各停: 0, 区快: 1, 快速: 2, 回送: 3 }
const PRIORITY = { 快速: 0, 区快: 1, 各停: 2, 回送: 3 }
const STOP_KUKAI = new Set([6, 7, ISONA, 14, 17, 20, ORIMOTO, 24, 25, 26, 27, 28, 29, 30, 31])
const STOP_RAPID = new Set([6, 7, ISONA, 14, 17, 20, ORIMOTO, 26, 28, 29, 30, 31])
const STOP_RAPID_AIR = new Set([0, 1, 2, 3, 4, ISONA, 14, 17, 20, ORIMOTO])

const hm = (h, m, s = 0) => h * 3600 + m * 60 + s
const oudTime = sec => `${Math.floor(sec / 3600)}${String(Math.floor(sec % 3600 / 60)).padStart(2, "0")}${String(sec % 60).padStart(2, "0")}`
const clock = sec => `${Math.floor(sec / 3600)}:${String(Math.floor(sec % 3600 / 60)).padStart(2, "0")}${sec % 60 ? ":" + String(sec % 60).padStart(2, "0") : ""}`
const ceil15 = v => Math.ceil(v / 15) * 15
const rush = t => (t >= hm(6, 50) && t < hm(9, 0)) || (t >= hm(17, 0) && t < hm(19, 30))

const trains = []
const problems = []
let serial = 0
function makeTrain(type, from, to, at, extra = {}) {
  const nodes = route(from, to)
  const dir = nodes[0].dep < nodes[nodes.length - 1].arr ? "Kudari" : "Nobori"
  const train = { id: ++serial, type, from, to, planned: at, nodes, dir, holds: [], ops: { A: {}, B: {}, child: [] }, track: new Map(), ...extra }
  trains.push(train)
  return train
}

// 系統: [種別, 始発, 終着, 停車駅]
const SERVICES = {
  A: { type: "各停", down: [CITY, ORIMOTO] },
  B: { type: "区快", down: [CITY, KUNOYAMA] },
  F: { type: "快速", down: [CITY, KUNOYAMA] },
  C: { type: "各停", down: [AIRPORT, ORIMOTO] },
  G: { type: "快速", down: [AIRPORT, ORIMOTO] },
  D: { type: "各停", down: [AIRPORT, ISONA] },
  E: { type: "各停", down: [ORIMOTO, MIYA] },
}
// 時間帯ごとの間隔（分）。下り（神塚市・空港側から）と上りで時間帯の区切りをずらす
// （朝は上りのラッシュが先に始まり、その折り返しで下りのラッシュが始まる）
const BANDS = [
  { K: [hm(5, 0), hm(7, 0)], N: [hm(5, 0), hm(6, 30)], A: 15, B: 30, C: 30, D: 30, E: 30 },
  { K: [hm(7, 0), hm(9, 30)], N: [hm(6, 30), hm(9, 0)], A: 10, B: 10, F: 20, C: 30, D: 15, E: 20 },
  { K: [hm(9, 30), hm(16, 30)], N: [hm(9, 0), hm(16, 0)], A: 15, B: 20, C: 30, D: 20, E: 30 },
  { K: [hm(16, 30), hm(19, 30)], N: [hm(16, 0), hm(19, 0)], A: 10, B: 10, F: 20, C: 30, D: 15, E: 20 },
  { K: [hm(19, 30), hm(21, 30)], N: [hm(19, 0), hm(21, 30)], A: 15, B: 20, C: 30, D: 30, E: 30 },
  { K: [hm(21, 30), hm(23, 5)], N: [hm(21, 30), hm(23, 5)], A: 20, B: 30, C: 60, D: 30, E: 30 },
]
// 下りの発車の位相（毎時何分）。上りは「下りが着いて折り返す」時刻に合わせて自動で決める
// （位相は待避・折返し・番線の重なりが少なくなるように探索して決めた値）
const PHASE = { A: 0, B: 16, F: 16, C: 13, G: 29, D: 17, E: 27, ...(process.env.PHASE ? JSON.parse(process.env.PHASE) : {}) }
// 余りを下りの終着側で取る系統は、上りの位相を自由に決められる（未指定なら折返しが最短になる位相）
const UP_PHASE = { A: 2, G: 20, D: 7, C: 12, ...(process.env.UP_PHASE ? JSON.parse(process.env.UP_PHASE) : {}) }
// 折返しの最小（分）と、1往復を間隔の倍数にそろえるための余りをどちらの終着で取るか
const MIN_TURN = { A: [5, 8], B: [6, 6], F: [6, 6], C: [6, 6], G: [6, 6], D: [5, 5], E: [6, 5] } // [下りの始発側, 下りの終着側]
const SLACK_AT = { A: "far", B: "origin", F: "origin", C: "far", G: "far", D: "far", E: "origin" } // 織本・磯名・神塚市（4線）で待つ
// ---------------------------------------------------------------- 停車・時分
function stops(train, node, index) {
  if (index === 0 || index === train.nodes.length - 1) return true
  if (train.forceStop?.has(index)) return true
  if (train.type === "回送") return false
  if (train.type === "各停") return true
  if (train.type === "区快") return STOP_KUKAI.has(node.p) || (train.daigaku && node.p === DAIGAKU)
  return (train.service === "G" ? STOP_RAPID_AIR : STOP_RAPID).has(node.p)
}
function dwell(train, node, at) {
  if (node.arr !== node.dep && train.type !== "回送") return rush(at) ? 60 : 45 // 磯名で空港支線と本線を行き来
  if (!MAJOR.has(node.p)) return 0
  if (train.addCar && node.p === ORIMOTO) return 150
  return rush(at) ? 45 : 30
}
const run = (a, b, stopA, stopB) => SEG[segKey(a, b)] - (stopA ? 0 : PASS_SAVE) - (stopB ? 0 : PASS_SAVE)

// 止まらずに走ったときの所要時間（分、上りの位相を決めるのに使う）
function freeRun(type, service, from, to) {
  const probe = { type, service, nodes: route(from, to), planned: hm(12, 0) }
  const n = probe.nodes.length
  let t = 0
  for (let k = 1; k < n; k++) {
    const sa = stops(probe, probe.nodes[k - 1], k - 1), sb = stops(probe, probe.nodes[k], k)
    t += run(probe.nodes[k - 1], probe.nodes[k], sa || type === "回送", sb || type === "回送")
    if (k < n - 1 && sb) t += dwell(probe, probe.nodes[k], hm(12, 0))
  }
  return t / 60
}
const firstAt = (from, step, phase) => from + ((((phase - from / 60) % step) + step) % step) * 60
for (const band of BANDS) {
  for (const [key, service] of Object.entries(SERVICES)) {
    const spec = band[key]; if (!spec) continue
    const [downStep, upStep] = Array.isArray(spec) ? spec : [spec, spec]
    const step = downStep || upStep
    const [a, b] = service.down
    const downPhase = PHASE[key]
    const rk = freeRun(service.type, key, a, b), rn = freeRun(service.type, key, b, a)
    const [minO, minF] = MIN_TURN[key]
    const cycle = Math.ceil((rk + rn + minO + minF) / step) * step
    const farTurn = SLACK_AT[key] === "far" ? cycle - rk - rn - minO : minF
    const upPhase = SLACK_AT[key] === "far" && UP_PHASE[key] !== undefined ? UP_PHASE[key] : Math.ceil(downPhase + rk + farTurn)
    if (downStep) for (let t = firstAt(band.K[0], downStep, downPhase); t < band.K[1]; t += downStep * 60) makeTrain(service.type, a, b, t, { service: key })
    if (upStep) for (let t = firstAt(band.N[0], upStep, upPhase); t < band.N[1]; t += upStep * 60) makeTrain(service.type, b, a, t, { service: key })
  }
}

// 終電の後始末: 24時までに着かない列車は作らない（目安で判定し、確定後にも確認する）
for (let i = trains.length - 1; i >= 0; i--) if (trains[i].planned > hm(23, 5)) trains.splice(i, 1)

// 朝の区間快速の一部（下りは神塚市 6:45〜8:15 発、上りは久野山 7:00〜8:00 発の1本おき）は安良大学前に特別停車
{
  const ups = trains.filter(t => t.service === "B" && t.dir === "Nobori" && t.planned >= hm(7, 0) && t.planned <= hm(8, 0)).sort((a, b) => a.planned - b.planned)
  ups.forEach((t, i) => { if (i % 2 === 0) t.daigaku = true })
  for (const t of trains) if (t.service === "B" && t.dir === "Kudari" && t.planned >= hm(6, 45) && t.planned <= hm(8, 15)) t.daigaku = true
}


// ---------------------------------------------------------------- 時刻を決める
const fixed = { Kudari: [], Nobori: [] }
function schedule(train) {
  const nodes = train.nodes, n = nodes.length
  const stop = nodes.map((node, i) => stops(train, node, i))
  const holdable = i => i === 0 || (i < n - 1 && HOLD.has(nodes[i].p) && (stop[i] || train.type === "回送"))
  const arr = new Array(n), dep = new Array(n)
  arr[0] = train.planned
  let i = 0, depart = train.planned
  train.holds = []
  for (;;) {
    let j = i + 1
    while (j < n - 1 && !holdable(j)) j++
    for (let guard = 0; ; guard++) {
      dep[i] = depart
      for (let k = i + 1; k <= j; k++) {
        // 回送は各停と同じ速さで走らせる（各停に追いついて詰まらないように）
        const slow = train.type === "回送"
        arr[k] = dep[k - 1] + run(nodes[k - 1], nodes[k], stop[k - 1] || slow, stop[k] || slow)
        dep[k] = k === n - 1 ? arr[k] : arr[k] + (stop[k] ? dwell(train, nodes[k], arr[k]) : 0)
      }
      let delay = 0
      for (const other of fixed[train.dir]) {
        const common = []
        for (let k = i; k < j; k++) {
          const o = other.seg.get(segKey(nodes[k], nodes[k + 1])); if (!o) continue
          common.push({ entry: dep[k], exit: arr[k + 1], o })
        }
        if (!common.length) continue
        const ahead = common[0].entry < common[0].o.entry
        if (ahead && common.every(c => c.o.entry - c.entry >= HEADWAY && c.o.exit - c.exit >= HEADWAY)) continue
        for (const c of common) delay = Math.max(delay, c.o.entry + HEADWAY - c.entry, c.o.exit + HEADWAY - c.exit)
      }
      // 待避駅の副本線は1本ずつ: 先に止まっている各停が出るまで着かない
      if ((train.type === "各停" && stop[j] || train.type === "回送") && HOLD.has(nodes[j].p) && j < n - 1) {
        for (const other of fixed[train.dir]) {
          if (other.type !== "各停" && !other.holds.includes(nodes[j].p)) continue
          const k = other.nodes.findIndex(node => node.p === nodes[j].p)
          if (k <= 0 || k >= other.nodes.length - 1 || !other.stop[k]) continue
          if (arr[j] < other.dep[k] + 30 && arr[j] + 60 > other.arr[k] - 30) delay = Math.max(delay, other.dep[k] + 30 - arr[j])
        }
      }
      if (delay <= 0) break
      depart += ceil15(delay)
      if (guard > 60) throw new Error(`時刻が決まらない: ${train.type} ${nameOf(train.from)} ${clock(train.planned)}`)
    }
    // 待避駅で副本線に止まる列車は、ほかの列車と副本線の時間が重ならないように（重なれば始発を1分遅らせてやり直す）
    if (i > 0 && HOLD.has(nodes[i].p) && nodes[i].arr === nodes[i].dep) {
      const held = depart > arr[i] + dwell(train, nodes[i], arr[i])
      const side = train.type === "各停" || held
      if (side) {
        const p = nodes[i].p
        for (const other of fixed[train.dir]) {
          const k = other.nodes.findIndex(node => node.p === p)
          if (k <= 0 || k >= other.nodes.length - 1 || !other.stop[k]) continue
          if (!(other.type === "各停" || other.holds.includes(p))) continue
          if (arr[i] - 30 < other.dep[k] + 30 && depart + 30 > other.arr[k] - 30) {
            train.retry = (train.retry || 0) + 1
            if (train.retry > 40) break // あきらめる（番線の割り当てで重なりとして出る）
            train.planned += 60
            train.forceStop = null
            return schedule(train)
          }
        }
      }
    }
    if (i > 0 && depart > arr[i] + dwell(train, nodes[i], arr[i])) {
      train.holds.push(nodes[i].p)
      if (!stop[i]) {
        // 回送の運転停車: 止まる駅に変えてやり直す（前の区間の時分が変わるので最初から）
        stop[i] = true
        train.forceStop = (train.forceStop || new Set()).add(i)
        return schedule(train)
      }
    }
    if (j === n - 1) break
    i = j
    depart = arr[i] + dwell(train, nodes[i], arr[i])
  }
  train.arr = arr; train.dep = dep; train.stop = stop
  train.depart = dep[0]; train.arrive = arr[n - 1]
  train.seg = new Map()
  for (let k = 0; k < n - 1; k++) train.seg.set(segKey(nodes[k], nodes[k + 1]), { entry: dep[k], exit: arr[k + 1] })
  fixed[train.dir].push(train)
}

// 増結する列車（上りの区間快速・快速で、織本に着くのが朝 6:50〜8:10・夕方 16:10〜17:20 のもの）は停車時間が変わるので、先に印を付ける
function markAddCar() {
  for (const t of trains) {
    if (t.dir !== "Nobori" || !(t.service === "B" || t.service === "F")) continue
    const k = t.nodes.findIndex(node => node.p === ORIMOTO)
    // 目安: 久野山から織本まで 約18分
    const at = t.planned + 18 * 60
    t.addCar = (at >= hm(6, 50) && at <= hm(8, 10)) || (at >= hm(16, 10) && at <= hm(17, 20))
    if (k < 0) t.addCar = false
  }
}
markAddCar()
for (const t of [...trains].sort((a, b) => PRIORITY[a.type] - PRIORITY[b.type] || a.planned - b.planned)) schedule(t)

// ---------------------------------------------------------------- 編成の充当
const TURN = 300, TURN_ORIMOTO = 360
const IDLE_MAX = 1800
const DEPOT_OUT = 180, DEPOT_IN = 180
const STABLE_UNTIL = hm(6, 45) // これより前の始発は、前の晩から留置していた編成
const DAY_END = hm(20, 30) // これより後に空いた編成は、その駅で夜間留置
const terminals = new Set()
for (const t of trains) { terminals.add(t.from); terminals.add(t.to) }

const sets = []
function newSet(at, place) { const set = { trains: [], outPlace: place, outAt: at }; sets.push(set); return set }

function kaiso(from, to, plannedDep) {
  const t = makeTrain("回送", from, to, plannedDep, { service: "回" })
  schedule(t)
  return t
}
function unschedule(train) {
  const list = fixed[train.dir]; list.splice(list.indexOf(train), 1)
  trains.splice(trains.indexOf(train), 1)
}
// 車庫（織本）から、at までに place へ回送で届ける
function deliverFromDepot(place, needBy) {
  let plan = needBy - Math.round(freeRun("回送", "回", ORIMOTO, place) * 60) - 300
  for (let tries = 0; tries < 30; tries++) {
    const t = kaiso(ORIMOTO, place, plan)
    if (t.arrive <= needBy) return t
    unschedule(t)
    plan -= 300
  }
  return null
}

function assign() {
  const pool = new Map([...terminals].map(p => [p, []]))
  const events = []
  for (const t of trains) {
    if (t.type === "回送") continue
    events.push({ kind: "dep", at: t.depart, place: t.from, train: t })
    events.push({ kind: "arr", at: t.arrive, place: t.to, train: t })
  }
  events.sort((a, b) => a.at - b.at || (a.kind === "arr" ? -1 : 1))
  const retire = (item, place, now) => {
    const set = item.set
    if (place === ORIMOTO || item.at >= DAY_END) { set.inPlace = place; return }
    // 昼間に空いた編成は回送で車庫へ
    const t = kaiso(place, ORIMOTO, item.at + TURN)
    set.trains.push(t); t.set = set; set.inPlace = ORIMOTO
  }
  for (const ev of events) {
    const list = pool.get(ev.place)
    if (ev.kind === "arr") { list.push({ set: ev.train.set, at: ev.at }); continue }
    for (let k = list.length - 1; k >= 0; k--) if (ev.at - list[k].at > (ev.place === ORIMOTO ? IDLE_MAX : ev.place === MIYA ? 1200 : 1800)) { retire(list[k], ev.place, ev.at); list.splice(k, 1) }
    list.sort((a, b) => a.at - b.at)
    const need = ev.place === ORIMOTO ? TURN_ORIMOTO : TURN
    let k = list.findIndex(item => ev.at - item.at >= need && item.set.trains.at(-1).service === ev.train.service)
    if (k < 0) k = list.findIndex(item => ev.at - item.at >= need)
    let set
    if (k >= 0) { set = list[k].set; list.splice(k, 1) }
    else if (ev.place === ORIMOTO || ev.at < STABLE_UNTIL) set = newSet(ev.at - DEPOT_OUT, ev.place)
    else {
      let t = deliverFromDepot(ev.place, ev.at - TURN)
      // 回送が混んでいて30分以上前にしか着けないなら、朝のうちは前の晩から留置していた編成を使う
      if (t && t.arrive < ev.at - 1800 && ev.at < hm(9, 30)) { unschedule(t); t = null }
      if (t) { set = newSet(t.depart - DEPOT_OUT, ORIMOTO); set.trains.push(t); t.set = set }
      else { set = newSet(ev.at - DEPOT_OUT, ev.place); set.lateStable = true }
    }
    set.trains.push(ev.train); ev.train.set = set
  }
  for (const [place, list] of pool) for (const item of list) {
    if (item.at < DAY_END && place !== ORIMOTO) retire(item, place, item.at)
    else item.set.inPlace = place
  }
}
assign()

// 夜間留置の数をそろえる: 朝その駅から出る編成の数 ＝ 夜その駅に入る編成の数
const STABLE_CAP = { [CITY]: 6, [KUNOYAMA]: 4, [AIRPORT]: 3, [MIYA]: 2, [ISONA]: 3 } // 留置線（＋ホームの一部）
for (const place of Object.keys(STABLE_CAP).map(Number)) {
  const morning = sets.filter(s => s.outPlace === place).sort((a, b) => a.trains[0].depart - b.trains[0].depart)
  const night = sets.filter(s => s.inPlace === place).sort((a, b) => a.trains[a.trains.length - 1].arrive - b.trains[b.trains.length - 1].arrive)
  const keep = Math.min(morning.length, night.length, STABLE_CAP[place])
  // 朝の余り → 車庫から回送
  for (const [n, set] of morning.slice(keep).entries()) {
    const first = set.trains[0]
    // 始発前に車庫から回送しておく
    const t = first.depart < hm(9, 30) ? kaiso(ORIMOTO, place, hm(4, 15) + n * 300) : deliverFromDepot(place, first.depart - TURN)
    if (!t || t.arrive > first.depart - TURN) { problems.push(`留置が多すぎる: ${nameOf(place)} ${clock(first.depart)}`); continue }
    set.trains.unshift(t); t.set = set
    set.outPlace = ORIMOTO; set.outAt = t.depart - DEPOT_OUT
  }
  // 夜の余り → 回送で車庫へ（早く着いた編成から）
  for (const set of night.slice(0, night.length - keep)) {
    const last = set.trains[set.trains.length - 1]
    const t = kaiso(place, ORIMOTO, last.arrive + TURN)
    set.trains.push(t); t.set = set; set.inPlace = ORIMOTO
  }
}

// ---------------------------------------------------------------- 増結・解結
const couplings = []
for (const set of sets) {
  set.trains.forEach((t, index) => {
    if (!t.addCar) return
    const k = t.nodes.findIndex(node => node.p === ORIMOTO)
    const release = set.trains.slice(index + 1).find(x => x.dir === "Kudari" && x.nodes.some(node => node.p === ORIMOTO))
    if (!release) throw new Error(`解結する列車がない: ${clock(t.depart)}`)
    const rk = release.nodes.findIndex(node => node.p === ORIMOTO)
    couplings.push({
      train: t, k, at: t.arr[k] + 60, out: t.arr[k] - 360,
      release, rk, releaseAt: release.arr[rk] + 30, releaseIn: release.arr[rk] + 300,
      through: set.trains.slice(index + 1, set.trains.indexOf(release)),
    })
  })
}
couplings.sort((a, b) => a.out - b.out)

// ---------------------------------------------------------------- 運番
{
  const list = sets.map(set => ({ set, start: set.trains[0].depart, end: set.trains[set.trains.length - 1].arrive })).sort((a, b) => a.start - b.start)
  const groups = { all: [], am: [], pm: [] }
  for (const item of list) {
    if (item.start < hm(10, 0) && item.end <= hm(11, 30)) groups.am.push(item)
    else if (item.start >= hm(14, 30) && item.end <= hm(21, 30)) groups.pm.push(item)
    else groups.all.push(item)
  }
  const pad = n => String(n).padStart(2, "0")
  if (groups.all.length > 40 || groups.am.length > 20 || groups.pm.length > 10 || couplings.length > 29) throw new Error(`運番が足りない: ${groups.all.length}/${groups.am.length}/${groups.pm.length}/${couplings.length}`)
  groups.all.forEach((item, i) => { item.set.number = pad(i + 1); item.set.kind = "終日" })
  groups.am.forEach((item, i) => { item.set.number = pad(41 + i); item.set.kind = "朝" })
  groups.pm.forEach((item, i) => { item.set.number = pad(61 + i); item.set.kind = "夕" })
  couplings.forEach((c, i) => { c.number = String(71 + i) })
}

// ---------------------------------------------------------------- 作業（Operation）
const rawIndex = (t, row) => (t.dir === "Kudari" ? row : 36 - row)
const addOp = (t, side, row, value, first = false) => {
  const key = rawIndex(t, row)
  const list = (t.ops[side][key] ||= [])
  first ? list.unshift(value) : list.push(value)
}
const firstRow = t => t.nodes[0].dep
const lastRow = t => t.nodes[t.nodes.length - 1].arr

// ---------------------------------------------------------------- 番線
const occ = new Map() // `${駅}:${番線}` → [{from,to,label}]
function free(p, track, from, to) { return (occ.get(`${p}:${track}`) || []).every(o => to <= o.from || from >= o.to) }
function take(p, candidates, from, to, label) {
  for (const track of candidates) if (free(p, track, from, to)) { (occ.get(`${p}:${track}`) || occ.set(`${p}:${track}`, []).get(`${p}:${track}`)).push({ from, to, label }); return track }
  problems.push(`番線が足りない: ${nameOf(p)} ${clock(from)}〜${clock(to)} ${label}`)
  return candidates[0]
}
const ALL = p => ROWS[p].tracks.map((_, i) => i)
const TERM = {
  [CITY]: { plat: [0, 1, 2, 3], siding: [4, 5, 6, 7] },
  [KUNOYAMA]: { plat: [0, 1, 2], siding: [3, 4] },
  [AIRPORT]: { plat: [0, 1], siding: [2, 3] },
  [MIYA]: { plat: [0, 1], siding: [] },
  [ISONA]: { plat: [4, 1, 2], siding: [5, 6] },
  [ORIMOTO]: { plat: [4, 5, 0, 3, 1, 2], siding: [6, 7, 8, 9] },
}
const TERMINAL_TRACKS = Object.fromEntries(Object.entries(TERM).map(([p, v]) => [p, v.plat]))
const ORI = { downSide: 0, downMain: 1, upMain: 2, upSide: 3, turn: [4, 5], siding: [6, 7, 8, 9] }

// 増結: 増結編成は出区して織本の上り本線（3番線）で待つ
for (const c of couplings) {
  c.track = take(ORIMOTO, [ORI.upMain, ORI.upSide], c.out + 60, c.train.dep[c.k] + 30, `増結${c.number}`)
  c.train.track.set(c.k, c.track)
}

// 途中駅
function trackChoice(t, i) {
  const node = t.nodes[i], p = node.p, down = t.dir === "Kudari"
  const local = t.type === "各停" || t.holds.includes(p)
  const row = ROWS[p]
  if (row.tracks.length <= 2) return [down ? 0 : 1]
  if (p === ISONA) {
    if (node.arr !== node.dep || t.from <= 4 || t.to <= 4) return down ? [1, 0] : [2, 3] // 空港支線との行き来
    return down ? (local ? [1, 0] : [0, 1]) : (local ? [2, 3] : [3, 2])
  }
  if (p === 14) return down ? (local ? [2, 0] : [0, 2]) : (local ? [2, 1] : [1, 2])
  if (p === 26) return down ? (local ? [1, 0] : [0, 1]) : (local ? [1, 2] : [2, 1])
  if (p === 17 || p === ORIMOTO) return down ? (local ? [0, 1] : [1, 0]) : (local ? [3, 2] : [2, 3])
  return ALL(p)
}
for (const t of [...trains].sort((a, b) => a.depart - b.depart)) {
  t.nodes.forEach((node, i) => {
    if (t.track.has(i) || i === 0 || i === t.nodes.length - 1) return
    const rel = couplings.find(c => c.release === t && c.rk === i)
    const to = rel ? rel.releaseIn : t.dep[i] + 30
    t.track.set(i, take(node.p, trackChoice(t, i), t.arr[i] - 30, to, `${t.type}${clock(t.arr[i])}`))
  })
}

// 編成ごとに、終着駅で着いてから次に出るまで
for (const set of sets) {
  const list = set.trains
  const first = list[0]
  const p0 = first.from
  first.track.set(0, take(p0, TERMINAL_TRACKS[p0] || ALL(p0), set.outAt, first.depart + 30, `出区 ${first.type}`))
  for (let i = 0; i < list.length; i++) {
    const a = list[i], b = list[i + 1]
    const p = a.to, last = a.nodes.length - 1
    const rel = couplings.find(c => c.release === a)
    const holdTo = rel ? rel.releaseIn : 0
    if (!b) {
      a.inAt = a.arrive + DEPOT_IN
      a.track.set(last, take(p, TERMINAL_TRACKS[p] || ALL(p), a.arrive - 30, Math.max(a.inAt, holdTo), `入区 ${a.type}`))
      continue
    }
    // 折返しまで長く空くときは、留置線へ入換（空いていれば）
    if (TERM[p]?.siding.length && b.depart - Math.max(a.arrive, holdTo) >= 480) {
      const shuntOut = Math.max(a.arrive + 120, holdTo), shuntIn = shuntOut + 60
      const backOut = b.depart - 180, backIn = b.depart - 120
      const siding = TERM[p].siding.find(tr => free(p, tr, shuntOut, backIn))
      const inCand = p === ORIMOTO ? [ORI.downSide, ...ORI.turn, ORI.downMain] : TERM[p].plat
      const outCand = p === ORIMOTO ? [ORI.upSide, ...ORI.turn, ORI.upMain] : TERM[p].plat
      const inTrack = inCand.find(tr => free(p, tr, a.arrive - 30, shuntIn))
      const outTrack = outCand.find(tr => free(p, tr, backOut, b.depart + 30))
      if (siding !== undefined && inTrack !== undefined && outTrack !== undefined && backOut - shuntIn >= 60) {
        take(p, [inTrack], a.arrive - 30, shuntIn, `折返し着 ${a.type}`)
        take(p, [siding], shuntOut, backIn, `留置 ${a.type}`)
        take(p, [outTrack], backOut, b.depart + 30, `折返し発 ${b.type}`)
        a.track.set(last, inTrack); b.track.set(0, outTrack)
        addOp(a, "A", lastRow(a), `0/${siding}$${oudTime(shuntOut)}/${oudTime(shuntIn)}$0`)
        addOp(b, "B", firstRow(b), `0/${siding}$${oudTime(backOut)}/${oudTime(backIn)}$0`)
        a.shunted = true
        continue
      }
    }
    const track = take(p, TERMINAL_TRACKS[p] || ALL(p), a.arrive - 30, Math.max(b.depart + 30, holdTo), `折返し ${a.type}→${b.type}`)
    a.track.set(last, track); b.track.set(0, track)
    addOp(a, "A", lastRow(a), "5/$0")
    addOp(b, "B", firstRow(b), "5/$")
  }
  // 出区・入区
  addOp(first, "B", firstRow(first), `3/${oudTime(set.outAt)}$/${set.number}`, true)
  const last = list[list.length - 1]
  addOp(last, "A", lastRow(last), `3/${oudTime(last.inAt)}$`)
}

// 増結・解結の作業
for (const c of couplings) {
  const row = c.train.nodes[c.k].dep
  addOp(c.train, "A", row, `1/0$${oudTime(c.at)}`)
  c.train.ops.child.push({ key: `${rawIndex(c.train, row)}A.0B`, value: `3/${oudTime(c.out)}$/${c.number}` })
  c.train.bikou = `織本から10両（${c.number}運用を増結）`
  for (const t of c.through) t.bikou = "10両"
  const rrow = c.release.nodes[c.rk].arr
  addOp(c.release, "A", rrow, `2/0$1/${oudTime(c.releaseAt)}`, true)
  c.release.ops.child.push({ key: `${rawIndex(c.release, rrow)}A.0A`, value: `3/${oudTime(c.releaseIn)}$` })
  c.release.bikou = `織本まで10両（${c.number}運用を解結）`
}

// ---------------------------------------------------------------- 確認
for (const dir of ["Kudari", "Nobori"]) {
  const list = fixed[dir]
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const A = list[a], B = list[b]
    for (const [key, sa] of A.seg) {
      const sb = B.seg.get(key); if (!sb) continue
      if (Math.sign(sb.entry - sa.entry) !== Math.sign(sb.exit - sa.exit)) problems.push(`追い越し: ${A.type}${clock(A.depart)} ${B.type}${clock(B.depart)} 行${key}`)
      if (Math.abs(sb.entry - sa.entry) < HEADWAY || Math.abs(sb.exit - sa.exit) < HEADWAY) problems.push(`間隔不足: ${A.type}${clock(A.depart)} ${B.type}${clock(B.depart)} 行${key}`)
    }
  }
}
for (const t of trains) if (Math.max(t.arrive, t.inAt || 0) >= hm(24, 0)) problems.push(`24時を過ぎる: ${t.type} ${clock(t.depart)}`)
for (const c of couplings) if (c.releaseAt <= c.at) problems.push("解結が増結より前")

// ---------------------------------------------------------------- 列車番号
for (const dir of ["Kudari", "Nobori"]) {
  const list = trains.filter(t => t.dir === dir).sort((a, b) => a.depart - b.depart)
  const count = {}
  for (const t of list) {
    const h = Math.floor(t.depart / 3600)
    count[h] = (count[h] || 0) + 1
    const n = `${h}${String(dir === "Kudari" ? count[h] * 2 - 1 : count[h] * 2).padStart(2, "0")}`
    t.no = t.type === "回送" ? `回${n}` : n
  }
}

// ---------------------------------------------------------------- 書き出し
const out = patchPrefix(srcLines.slice(0, diaStart))
out.push("Dia.", "DiaName=平日ダイヤ", "MainBackColorIndex=0", "SubBackColorIndex=1", "BackPatternIndex=0", "PatternDiagramPreviewCycleSecond=600")
for (const dir of ["Kudari", "Nobori"]) {
  out.push(`${dir}.`)
  for (const t of trains.filter(x => x.dir === dir).sort((a, b) => a.depart - b.depart)) {
    const cells = new Array(37).fill("")
    const last = t.nodes.length - 1
    t.nodes.forEach((node, i) => {
      const trk = `$${t.track.get(i)}`
      const col = r => rawIndex(t, r)
      if (i === 0) { cells[col(node.dep)] = `1;${oudTime(t.dep[i])}${trk}`; return }
      if (i === last) { cells[col(node.arr)] = `1;${oudTime(t.arr[i])}/${trk}`; return }
      if (node.arr !== node.dep) {
        cells[col(node.arr)] = `1;${oudTime(t.arr[i])}/${trk}`
        cells[col(node.dep)] = `1;${oudTime(t.dep[i])}${trk}`
        return
      }
      if (!t.stop[i]) { cells[col(node.dep)] = `2;${oudTime(t.dep[i])}${trk}`; return }
      cells[col(node.dep)] = MAJOR.has(node.p) ? `1;${oudTime(t.arr[i])}/${oudTime(t.dep[i])}${trk}` : `1;${oudTime(t.dep[i])}${trk}`
    })
    while (cells.length && cells[cells.length - 1] === "") cells.pop()
    out.push("Ressya.", `Houkou=${dir}`, `Syubetsu=${TYPE_INDEX[t.type]}`, `Ressyabangou=${t.no}`, `EkiJikoku=${cells.join(",")}`)
    if (t.bikou) out.push(`Bikou=${t.bikou}`)
    const keys = [...new Set([...Object.keys(t.ops.B), ...Object.keys(t.ops.A)].map(Number))].sort((a, b) => a - b)
    for (const key of keys) {
      if (t.ops.B[key]) out.push(`Operation${key}B=${t.ops.B[key].join(",")}`)
      if (t.ops.A[key]) out.push(`Operation${key}A=${t.ops.A[key].join(",")}`)
      for (const c of t.ops.child.filter(c => c.key.startsWith(`${key}A.`))) out.push(`Operation${c.key}=${c.value}`)
    }
    out.push(".")
  }
  out.push(".")
}
out.push(".")
out.push(...srcLines.slice(tailStart))
while (out[out.length - 1] === "") out.pop()
writeFileSync(OUT, out.join("\r\n") + "\r\n", "utf8")

// ---------------------------------------------------------------- 結果
const by = (f) => trains.filter(f).length
console.log(`列車 ${trains.length}本（下り ${by(t => t.dir === "Kudari")}・上り ${by(t => t.dir === "Nobori")}）各停 ${by(t => t.type === "各停")} 区快 ${by(t => t.type === "区快")}（うち大学前停車 ${by(t => t.daigaku)}） 快速 ${by(t => t.type === "快速")} 回送 ${by(t => t.type === "回送")}`)
console.log(`運用 ${sets.length}（終日 ${sets.filter(s => s.kind === "終日").length}・朝だけ ${sets.filter(s => s.kind === "朝").length}・夕だけ ${sets.filter(s => s.kind === "夕").length}） 増結 ${couplings.length} 待避 ${trains.reduce((n, t) => n + t.holds.length, 0)}か所 留置線への入換 ${by(t => t.shunted)}`)
const place = {}
for (const s of sets) { place[nameOf(s.outPlace)] = (place[nameOf(s.outPlace)] || 0) + 1; place[nameOf(s.inPlace)] = (place[nameOf(s.inPlace)] || 0) - 1 }
console.log("出区−入区:", place)
if (process.env.VERBOSE) {
  for (const s of [...sets].sort((a, b) => a.number.localeCompare(b.number))) console.log(`  ${s.number} ${s.kind} ${nameOf(s.outPlace)} ${clock(s.outAt)} → ${nameOf(s.inPlace)} ${clock(s.trains.at(-1).arrive)} ${s.trains.length}本`)
  for (const c of couplings) console.log(`  増結${c.number}: ${c.train.no} 織本${clock(c.at)} → ${c.release.no} 織本${clock(c.releaseAt)} 解結`)
}
if (problems.length) { const cnt = {}; for (const p of problems) { const k = p.split(" ").slice(0, 2).join(" ").replace(/[0-9:〜]+$/, ""); cnt[k] = (cnt[k] || 0) + 1 }; console.log(cnt); console.log(`問題 ${problems.length}件`); problems.slice(0, 40).forEach(p => console.log("  " + p)); process.exitCode = 1 }
{
  const delay = trains.filter(t => t.type !== "回送").reduce((n, t) => n + (t.depart - t.planned) / 60, 0)
  const score = problems.length * 100 + delay + trains.filter(t => t.type === "回送").length * 3 + sets.length * 2
  console.log(`SCORE ${Math.round(score)} delay=${Math.round(delay)}`)
}
if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify(trains.map(t => ({ no: t.no, dir: t.dir, number: t.set?.number, type: t.type }))))
