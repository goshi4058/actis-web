/* ACTIS OUD2 Parser
 *
 * OUD2 -> ACTIS JSON
 *
 * This revision removes the unresolved Git conflict and keeps both OUD2
 * type colors separately:
 * JikokuhyouMojiColor = text color
 * JikokuhyouBackColor = background color
 * OUD2 8-digit color is 00BBGGRR -> CSS #RRGGBB.
 */

function normalizeTime(time) { if (!time) return ""; return String(time).trim() }
function normalizeOperationTime(raw) {
  if (!raw) return ""
  const value = String(raw).replace(/[^0-9]/g, "")
  if (value.length < 3) return ""
  if (value.length <= 4) return `${value.slice(0, -2) || "0"}:${value.slice(-2)}`
  const hour = value.slice(0, -4) || "0", minute = value.slice(-4, -2), second = value.slice(-2)
  return second === "00" ? `${hour}:${minute}` : `${hour}:${minute}:${second}`
}
function extractOperationTrackKey(value) {
  const text = String(value || ""), firstToken = text.split(",")[0] || text
  let match = firstToken.match(/^\s*\d+\/(\d+)/)
  if (match) return match[1]
  match = firstToken.match(/\$\/(\d+)/)
  return match ? match[1] : ""
}
function parseOperationNotes(rawValue, side) {
  const notes = []
  if (!rawValue) return notes
  String(rawValue).split(",").forEach(token => {
    const value = token.trim(); if (!value) return
    const parts = value.split("$"), head = (parts[0] || "").trim(), trackKey = extractOperationTrackKey(value)
    if (/^5\s*\/\s*\$?0\s*$/.test(value) || /^5\s*\/\s*$/.test(head)) return
    const depotMatch = head.match(/^3\/(\d{3,6})/)
    if (depotMatch) { notes.push({ label: side === "A" ? "入区" : "出庫", time: depotMatch[1], side, trackKey: "" }); return }
    let time = ""
    for (let i = 1; i < parts.length; i++) { const match = String(parts[i] || "").match(/(\d{3,6})\/(\d{0,6})/); if (match) { time = match[1]; break } }
    if (!time) { const match = value.match(/\$(\d{3,6})\//); if (match) time = match[1] }
    if (time) notes.push({ label: "入換発", time, side, trackKey })
  })
  const seen = new Set()
  return notes.filter(note => { const key = `${note.label}|${note.time}|${note.trackKey}`; if (seen.has(key)) return false; seen.add(key); return true })
}
function parseCouplingOperation(value, rawIndex, keySide, childSide = "") {
  const match = String(value || "").match(/^(\d+)\/([^$]*)(?:\$(.*))?$/)
  if (!match) return null

  const type = Number(match[1])
  // 通常の親Operationにある出区・入区は既存処理が扱う。
  // ここでは .0B などの子Operationに記述された補助イベントだけを追加する。
  if ((type === 3 || type === 4) && !childSide) return null

  const beforeDollar = String(match[2] || "").trim()
  const afterDollar = String(match[3] || "").trim()
  // 増結: 1/位置$時刻　解結: 2/位置$編成数/時刻　出区・入区: 3/時刻$運番
  const couplingTime = type === 1
    ? afterDollar.split("/")[0]
    : type === 2
      ? afterDollar.split("/")[1]
      : ""
  const timeToken = type === 1 || type === 2 ? couplingTime : beforeDollar
  const time = normalizeOperationTime(timeToken)
  if (!time) return null

  let label = ""
  if (type === 1) label = "増結 ●レ"
  else if (type === 2) label = "解結 ●レ"
  // 3 は出区・入区のどちらも表す。増結編成の前作業（.nB）なら出区、解結編成の後作業（.nA）なら入区
  else if (type === 3) label = (childSide || keySide) === "A" ? "入区" : "出区"
  else if (type === 4) label = "入区"
  else return null

  const operationNumber = type === 3 || type === 4
    ? (afterDollar.match(/(?:^|\/)([^/]+)\s*$/)?.[1] || "")
    : ""

  if ((type === 3 || type === 4) && operationNumber && operationNumber !== "0") {
    label = `${operationNumber}番運用 ${label}`
  }

  return {
    rawIndex,
    side: childSide || keySide,
    label,
    // 増解結は駅の記事として表示するため、時刻を記事本文へ重ねない。
    time: type === 1 || type === 2 ? "" : time,
    matchTime: type === 1 || type === 2 ? normalizeOperationTime(couplingTime) : "",
    trackKey: "",
    source: "oud2-operation"
  }
}

function parseOperationLine(train, line) {
  if (!train || !line) return
  const match = String(line).match(/^Operation(\d+)([AB])(?:\.(\d+)([AB]))?=(.*)$/)
  if (!match) return

  const rawIndex = parseInt(match[1], 10)
  const side = match[2]
  const childSide = match[4] || ""
  const value = match[5] || ""
  const isChildOperation = Boolean(match[3])

  // 増結・解結と、その編成の作業（子Operation）を、増結車の運用を組み立てるために控えておく
  if (!Array.isArray(train.couplingEvents)) train.couplingEvents = []
  value.split(",").forEach((token, tokenIndex) => {
    const type = Number(String(token).trim().match(/^(\d+)\//)?.[1])
    if (!Number.isFinite(type)) return
    train.couplingEvents.push({
      rawIndex,
      side,
      tokenIndex,
      childIndex: match[3] === undefined ? null : Number(match[3]),
      childSide,
      type,
      value: String(token).trim()
    })
  })

  // 1つの駅作業に複数の作業があるときはカンマ区切り（例: 解結のあとに入換）
  for (const token of value.split(",")) {
    const couplingOperation = parseCouplingOperation(token.trim(), rawIndex, side, childSide)
    if (!couplingOperation) continue
    if (!Array.isArray(train.couplingOperations)) train.couplingOperations = []
    train.couplingOperations.push(couplingOperation)
  }

  // Operation type 5 の $2 / $3 は、増結後に使用する列車番号を示す。
  // $2: 増結駅で当該列車のスタフを区切る。$3: 終点まで継続する。
  const continuationMatch = value.match(/^5\/\$(2|3)(?:\/|$)/)
  if (continuationMatch) {
    if (!Array.isArray(train.couplingContinuationOperations)) train.couplingContinuationOperations = []
    train.couplingContinuationOperations.push({ rawIndex, side, mode: Number(continuationMatch[1]) })
  }

  // 子Operationは増解結・入出区などの補助記述として保持し、
  // 列車の折返し判定に使う通常のoperationLinesには混ぜない。
  if (isChildOperation) return

  if (!Array.isArray(train.operationLines)) train.operationLines = []
  const notes = parseOperationNotes(value, side)
  train.operationLines.push({ rawIndex, side, value, notes })
  if (!Array.isArray(train.operationRemarks)) train.operationRemarks = []
  notes.forEach(note => train.operationRemarks.push({ rawIndex, side, label: note.label, time: normalizeOperationTime(note.time), trackKey: note.trackKey || "" }))
  const operationMatch = value.match(/\$\/([^,]+)/)
  if (operationMatch && operationMatch[1] && !train.unyo) train.unyo = operationMatch[1].trim()
}

function applyCouplingOperations(train) {
  if (!train || !Array.isArray(train.stations) || !Array.isArray(train.couplingOperations)) return
  for (const operation of train.couplingOperations) {
    const station = train.stations.find(item => Number(item?.rawIndex) === Number(operation.rawIndex))
    if (!station) continue
    if (!Array.isArray(station.operationRemarks)) station.operationRemarks = []
    const exists = station.operationRemarks.some(item =>
      item?.source === operation.source &&
      item?.label === operation.label &&
      item?.time === operation.time
    )
    if (!exists) station.operationRemarks.push({ ...operation })
    station.operationRemarks.sort((a, b) => {
      const aTime = String(a?.time || "").replace(/[^0-9]/g, "")
      const bTime = String(b?.time || "").replace(/[^0-9]/g, "")
      if (!aTime) return bTime ? 1 : 0
      if (!bTime) return -1
      return Number(aTime.padEnd(6, "0")) - Number(bTime.padEnd(6, "0"))
    })
  }
}

function applyCouplingContinuations(train) {
  if (!train || !Array.isArray(train.couplingContinuationOperations)) return

  for (const operation of train.couplingContinuationOperations) {
    // $2 / $3 は運転データ全体を切らず、スタフの表示範囲だけを制御する。
    train.staffCouplingMode = operation.mode
    if (operation.mode === 2) train.staffEndRawIndex = operation.rawIndex

    const station = Array.isArray(train.stations)
      ? train.stations.find(item => Number(item?.rawIndex) === Number(operation.rawIndex))
      : null
    if (!station) continue

    if (!Array.isArray(station.operationRemarks)) station.operationRemarks = []
    const exists = station.operationRemarks.some(item => String(item?.label || "").trim() === "増結 ●レ")
    if (!exists) {
      station.operationRemarks.push({
        rawIndex: operation.rawIndex,
        side: operation.side,
        label: "増結 ●レ",
        time: "",
        trackKey: "",
        source: "oud2-coupling-continuation"
      })
    }
  }
}
function linkCoupledContinuationTrains(trains) {
  // Operation type 5 の $2 を持つ列車を、同じ駅・近接時刻で増結する列車へ関連付ける。
  // 列車番号・運番・折返し関係は変更せず、スタフ上の連結先だけを保持する。
  for (const train of trains) {
    if (Number(train.staffCouplingMode) !== 2 || !Array.isArray(train.stations)) continue
    const continuation = train.couplingContinuationOperations?.find(item => Number(item.mode) === 2)
    if (!continuation) continue
    const station = train.stations.find(item => Number(item?.rawIndex) === Number(continuation.rawIndex))
    if (!station?.name) continue
    const trainTime = timeToSec(station.arrival || station.departure || station.single)
    let best = null
    let bestDiff = Infinity

    for (const candidate of trains) {
      if (candidate === train || !Array.isArray(candidate.stations)) continue
      for (const operation of candidate.couplingOperations || []) {
        if (operation.label !== "増結 ●レ") continue
        const couplingStation = candidate.stations.find(item => Number(item?.rawIndex) === Number(operation.rawIndex))
        if (!couplingStation || normalizeStation(couplingStation.name) !== normalizeStation(station.name)) continue
        const couplingTime = timeToSec(operation.matchTime || couplingStation.departure || couplingStation.arrival || couplingStation.single)
        if (trainTime < 0 || couplingTime < 0) continue
        const diff = Math.abs(couplingTime - trainTime)
        if (diff > 300 || diff >= bestDiff) continue
        best = candidate
        bestDiff = diff
      }
    }

    if (best) train.coupledContinuationTrainNo = String(best.trainNo || "")
  }
}

// 増結車の運用: 増結された編成が、どの列車のどこからどこまで併結して走るか
//   train.coupledUnits = [{ unyo, fromIndex, toIndex }]
//   fromIndex / toIndex はその列車の駅の rawIndex（null なら始発から／終着まで）
// 増結編成の運番は、増結作業の子Operation（増結編成の前作業）から取る:
//   3/時刻$/運番 … 出区して増結
//   5/…          … 前の列車から併合。同じ駅に「5/$3」（併合元）で着く列車の運番。見つからなければ「$」の後ろ（仮運番）
// 解結（2/位置$編成数/時刻）で、あとから増結した編成から順に切り離す。
function couplingChildren(train, parent) {
  return (train.couplingEvents || []).filter(event =>
    event.childIndex === parent.tokenIndex &&
    event.rawIndex === parent.rawIndex &&
    event.childSide &&
    // 子Operationのキーは「Operation13A.0B」のように親の向き（A/B）を含む
    event.side === parent.side
  )
}
function stationOfRaw(train, rawIndex) {
  return (train.stations || []).find(station => Number(station.rawIndex) === Number(rawIndex)) || null
}
function findMergingTrain(train, parent, trains, used) {
  const station = stationOfRaw(train, parent.rawIndex)
  if (!station) return null
  // 増結時刻（1/位置$時刻）。なければ駅の時刻
  const at = timeToSec(parent.value.split("$")[1] || station.departure || station.arrival || station.single)
  let best = null, bestDiff = Infinity
  for (const other of trains) {
    if (other === train || used.has(other) || !Array.isArray(other.stations) || !other.stations.length) continue
    const last = other.stations[other.stations.length - 1]
    if (normalizeStation(last.name) !== normalizeStation(station.name)) continue
    const merges = (other.couplingEvents || []).some(event => !event.childSide && event.side === "A" && /^5\/[^$]*\$3(?:\/|$)/.test(event.value))
    if (!merges) continue
    // 増結時刻までに着いている列車のうち、いちばん近いもの
    const diff = at - timeToSec(last.arrival || last.single)
    if (diff >= -60 && diff <= 1800 && diff < bestDiff) { best = other; bestDiff = diff }
  }
  if (best) used.add(best)
  return best
}
function assignCoupledUnits(trains) {
  trains.forEach(train => { train.coupledUnits = [] })
  const heads = trains.filter(train => !previousTrainOf.has(train))
  const usedMerging = new Set()
  for (const head of heads) {
    let attached = [] // 併結中の増結車 [{ unyo }]
    const seen = new Set()
    for (let train = head; train && !seen.has(train); train = nextTrainOf.get(train) || null) {
      seen.add(train)
      const units = attached.map(unit => ({ unyo: unit.unyo, fromIndex: null, toIndex: null }))
      const events = (train.couplingEvents || [])
        .filter(event => !event.childSide && (event.type === 1 || event.type === 2))
        .sort((a, b) => a.rawIndex - b.rawIndex || (a.side === b.side ? a.tokenIndex - b.tokenIndex : a.side === "B" ? -1 : 1))
      for (const event of events) {
        if (event.type === 1) {
          let unyo = ""
          for (const child of couplingChildren(train, event)) {
            if (child.type === 3) unyo = child.value.match(/\$\/?([^/,]+)\s*$/)?.[1] || ""
            else if (child.type === 5) unyo = String(findMergingTrain(train, event, trains, usedMerging)?.unyo || "") || (child.value.match(/\$\/?(\d+)\s*$/)?.[1] || "")
            if (unyo) break
          }
          if (!unyo) unyo = "増結"
          const unit = { unyo, fromIndex: event.rawIndex, toIndex: null }
          units.push(unit)
          attached.push({ unyo, unit })
        } else {
          const count = Math.max(1, Number(event.value.match(/\$(\d+)\//)?.[1]) || 1)
          for (let k = 0; k < count && attached.length; k++) {
            const released = attached.pop()
            const unit = [...units].reverse().find(item => item.unyo === released.unyo && item.toIndex === null)
            if (unit) unit.toIndex = event.rawIndex
          }
        }
      }
      train.coupledUnits = units.filter(unit => unit.unyo && unit.unyo !== String(train.unyo || ""))
      // 入区したら増結車も一緒に入区（つながりが切れたら終わり）
    }
  }
}

// OuDia の色（AABBGGRR の16進）を #RRGGBB にする
function oudColorToHex(value) {
  const color = String(value || "").trim().replace(/^0x/i, "")
  if (/^[0-9A-Fa-f]{8}$/.test(color)) return "#" + color.slice(6, 8) + color.slice(4, 6) + color.slice(2, 4)
  if (/^[0-9A-Fa-f]{6}$/.test(color)) return "#" + color  // 文字色の解析と同じ扱い
  return ""
}
function parseEkiJikoku(text) {
  if (!text) return []
  return String(text).split(",").map(value => {
    if (!value) return { arrival: "", departure: "", single: "", trackIdx: "", isPass: false, stopType: "3", typeChangeRef: null }
    let temp = value.trim(), dollarParts = temp.split("$"), trackIdx = ""
    if (dollarParts.length > 1) { temp = dollarParts[0]; trackIdx = dollarParts[1] || "" }
    let stopType = "1", arrival = "", departure = "", single = "", semicolon = temp.indexOf(";")
    if (semicolon !== -1) {
      stopType = temp.slice(0, semicolon); const time = temp.slice(semicolon + 1)
      if (time.includes("/")) { const parts = time.split("/"); arrival = normalizeTime(parts[0]); departure = normalizeTime(parts[1]) } else single = normalizeTime(time)
    } else stopType = temp
    return { arrival, departure, single, trackIdx, isPass: stopType === "2", stopType, typeChangeRef: null }
  })
}
function getTrackDisplay(station, trackIdx) {
  if (trackIdx === "" || trackIdx === null || trackIdx === undefined) return ""
  const tracks = Array.isArray(station?.tracks) ? station.tracks : []; if (!tracks.length) return ""
  const raw = String(trackIdx).trim(); if (!raw) return ""
  const numeric = /^-?\d+$/.test(raw) ? Number(raw) : NaN
  if (Number.isInteger(numeric)) {
    if (numeric >= 0 && numeric < tracks.length && String(tracks[numeric] ?? "").trim() !== "") return String(tracks[numeric]).trim()
    const oneBased = numeric - 1
    if (oneBased >= 0 && oneBased < tracks.length && String(tracks[oneBased] ?? "").trim() !== "") return String(tracks[oneBased]).trim()
  }
  const exact = tracks.find(value => String(value ?? "").trim() === raw)
  return exact !== undefined ? String(exact).trim() : ""
}
function createStationTimes(stations, ekiJikoku, direction, operationRemarks = []) {
  const result = [], count = Math.min(stations.length, ekiJikoku.length)
  for (let i = 0; i < count; i++) {
    const raw = ekiJikoku[i] || {}, stationIndex = direction === "Nobori" ? stations.length - 1 - i : i, station = stations[stationIndex]; if (!station) continue
    result.push({ rawIndex: i, name: station.name || "", shortName: station.timeName || "", diagramName: station.diagramName || "", trackIdx: raw.trackIdx || "", track: getTrackDisplay(station, raw.trackIdx), tracks: Array.isArray(station.tracks) ? [...station.tracks] : [], arrival: raw.arrival || "", departure: raw.departure || "", single: raw.single || "", isPass: raw.isPass === true, stopType: raw.stopType ?? "1", typeChangeRef: raw.typeChangeRef, remarks: "", operationRemarks: operationRemarks.filter(remark => Number(remark.rawIndex) === i) })
  }
  let start = -1, end = -1
  result.forEach((station, index) => { if (station.stopType === "0" || station.stopType === "3") return; if (start === -1) start = index; end = index })
  if (start === -1 || end === -1) return []
  const display = []
  for (let i = start; i <= end; i++) {
    const station = result[i]; if (!station || station.stopType === "0" || station.stopType === "3") continue
    let arrival = station.arrival, departure = station.departure
    if (station.single !== "") { if (i === end) arrival = station.single; else departure = station.single }
    if (i === start) arrival = ""; if (i === end) departure = ""
    display.push({ ...station, arrival, departure })
  }
  return display
}
function timeToSec(time) {
  if (time === undefined || time === null || String(time).trim() === "") return -1
  const value = String(time).replace(/[^0-9]/g, ""); if (!value) return -1
  let hour, minute, second = 0
  if (value.length <= 4) { hour = parseInt(value.slice(0, -2) || "0", 10); minute = parseInt(value.slice(-2), 10) }
  else { hour = parseInt(value.slice(0, -4) || "0", 10); minute = parseInt(value.slice(-4, -2), 10); second = parseInt(value.slice(-2), 10) }
  if (Number.isNaN(hour) || Number.isNaN(minute)) return -1
  return hour * 3600 + minute * 60 + second
}
function normalizeStation(name) { return String(name || "").replace(/\s+/g, "").trim() }
function resolveOperationStation(train, operation) {
  if (!train || !Array.isArray(train.stations) || !operation) return null
  const row = train.stations.find(station => Number(station.rawIndex) === Number(operation.rawIndex)); if (row) return row
  return operation.side === "B" ? (train.stations[0] || null) : (train.stations[train.stations.length - 1] || null)
}
function buildOperationEvents(train) {
  if (!train || !Array.isArray(train.operationLines) || !train.operationLines.length) return []
  const events = []
  train.operationLines.forEach(operation => {
    const station = resolveOperationStation(train, operation); if (!station) return
    const notes = Array.isArray(operation.notes) ? operation.notes : [], note = notes.find(item => item && item.time && item.label !== "入区" && item.label !== "出庫"); if (!note) return
    const sec = timeToSec(note.time); if (sec < 0) return
    events.push({ role: operation.side === "B" ? "out" : "in", side: operation.side, station: station.name || "", rawIndex: operation.rawIndex, time: note.time, sec, trackKey: note.trackKey || "", train })
  })
  return events
}
function hasOperationSide(train, side) {
  if (!train || !Array.isArray(train.operationLines)) return false
  return train.operationLines.some(operation => operation && operation.side === side && (Array.isArray(operation.notes) ? operation.notes : []).some(note => note && note.time))
}
// 列車どうしのつながりは列車オブジェクトで持つ（列車番号の重複・空欄があっても取り違えないように）。
// nextTrainNo / previousTrainNo は表示用にこれまでどおり入れる。
const nextTrainOf = new WeakMap(), previousTrainOf = new WeakMap()
function linkTrains(current, next) {
  nextTrainOf.set(current, next); previousTrainOf.set(next, current)
  current.nextTrainNo = next.trainNo || ""; next.previousTrainNo = current.trainNo || ""
}
function linkTrainsByOperation(sortedTrains) {
  const inEvents = [], outEvents = []
  sortedTrains.forEach(train => { train.operationTurnback = null; buildOperationEvents(train).forEach(event => event.role === "in" ? inEvents.push(event) : outEvents.push(event)) })
  inEvents.sort((a, b) => a.sec - b.sec); outEvents.sort((a, b) => a.sec - b.sec)
  inEvents.forEach(inEvent => {
    const current = inEvent.train; if (!current || nextTrainOf.has(current)) return
    let best = null, bestDiff = Infinity
    outEvents.forEach(outEvent => {
      const candidate = outEvent.train
      if (!candidate || candidate === current || previousTrainOf.has(candidate)) return
      if (normalizeStation(inEvent.station) !== normalizeStation(outEvent.station)) return
      if (outEvent.sec < inEvent.sec) return
      if (inEvent.trackKey && outEvent.trackKey && String(inEvent.trackKey) !== String(outEvent.trackKey)) return
      const diff = outEvent.sec - inEvent.sec; if (diff < bestDiff) { bestDiff = diff; best = outEvent }
    })
    if (!best) return
    const next = best.train; linkTrains(current, next)
    current.operationTurnback = { station: inEvent.station, inTime: inEvent.time, outTime: best.time, trackKey: inEvent.trackKey || best.trackKey || "" }
  })
}
function linkPhysicalTrains(sortedTrains) {
  sortedTrains.forEach(train => {
    if (nextTrainOf.has(train) || hasOperationSide(train, "A") || !Array.isArray(train.stations) || !train.stations.length) return
    const last = train.stations[train.stations.length - 1], endTime = timeToSec(last.arrival || last.departure || last.single); if (endTime < 0) return
    let best = null, bestDiff = Infinity
    sortedTrains.forEach(candidate => {
      if (candidate === train || hasOperationSide(candidate, "B") || previousTrainOf.has(candidate) || !Array.isArray(candidate.stations) || !candidate.stations.length) return
      const first = candidate.stations[0], startTime = timeToSec(first.departure || first.arrival || first.single); if (startTime < 0 || startTime < endTime) return
      if (normalizeStation(last.name) !== normalizeStation(first.name)) return
      if (last.track && first.track && String(last.track) !== String(first.track)) return
      const diff = startTime - endTime; if (diff < bestDiff) { bestDiff = diff; best = candidate }
    })
    if (best) linkTrains(train, best)
  })
}
function assignOperations(trains) {
  const groups = [], visited = new Set()
  trains.forEach(train => {
    if (visited.has(train) || previousTrainOf.has(train)) return
    const group = []; let current = train
    while (current && !visited.has(current)) { group.push(current); visited.add(current); current = nextTrainOf.get(current) || null }
    if (group.length) groups.push(group)
  })
  trains.forEach(train => { if (!visited.has(train)) { groups.push([train]); visited.add(train) } })
  groups.forEach(group => {
    // 通常の折返し・運用連鎖では従来どおり運番を補完する。
    // ただし増結関係で明示的に接続した列車間は別運番として扱う。
    const segments = []
    let segment = []
    for (const train of group) {
      const previous = segment[segment.length - 1]
      const couplingBoundary = previous && (
        String(previous.coupledContinuationTrainNo || "") === String(train.trainNo || "") ||
        String(train.coupledContinuationTrainNo || "") === String(previous.trainNo || "")
      )
      if (couplingBoundary) {
        segments.push(segment)
        segment = []
      }
      segment.push(train)
    }
    if (segment.length) segments.push(segment)

    segments.forEach(part => {
      let knownUnyo = ""
      for (const train of part) {
        if (train.unyo && String(train.unyo).trim() !== "") {
          knownUnyo = String(train.unyo).trim()
          break
        }
      }
      if (!knownUnyo) return
      part.forEach((train, index) => {
        if (!train.unyo || String(train.unyo).trim() === "") train.unyo = knownUnyo
        train.operationSequence = index + 1
        train.operationLength = part.length
      })
    })
  })
  return groups
}
function analyzeOperations(trains) {
  trains.forEach(train => { nextTrainOf.delete(train); previousTrainOf.delete(train); train.nextTrainNo = ""; train.previousTrainNo = ""; train.operationSequence = null; train.operationLength = null; train.operationTurnback = null })
  const sortedTrains = [...trains].sort((a, b) => { const aFirst = a.stations?.[0], bFirst = b.stations?.[0]; return timeToSec(aFirst?.departure || aFirst?.arrival || aFirst?.single) - timeToSec(bFirst?.departure || bFirst?.arrival || bFirst?.single) })
  linkTrainsByOperation(sortedTrains); linkPhysicalTrains(sortedTrains); return assignOperations(sortedTrains)
}

function parseOud2(text, fileName = "") {
  const lines = String(text).replace(/\r/g, "").split("\n")
  const result = { fileName, fileType: "", railwayName: "", downAlias: "", upAlias: "", stations: [], trainTypes: [], diagrams: [], trains: { Kudari: [], Nobori: [] } }
  let section = "", inEkiTrack2 = false, currentStation = null, currentTrainType = null, currentDiagram = null, currentTrain = null, diaIndex = 0

  for (const rawLine of lines) {
    const line = rawLine.trim(); if (!line) continue
    if (line === ".") { if (inEkiTrack2) { inEkiTrack2 = false; continue }; currentStation = null; currentTrainType = null; currentDiagram = null; currentTrain = null; continue }
    if (line === "EkiTrack2." && currentStation) { inEkiTrack2 = true; continue }
    if (line === "Eki.") { inEkiTrack2 = false; section = "Eki"; currentStation = { name: "", timeName: "", diagramName: "", timeFormat: "", scale: "", downMain: "", upMain: "", tracks: [] }; result.stations.push(currentStation); continue }
    if (line === "Ressyasyubetsu.") { section = "Ressyasyubetsu"; currentTrainType = { name: "", abbreviation: "", trainTypeColor: "", JikokuhyouMojiColor: "", JikokuhyouBackColor: "", diagramColor: "", diagramStyle: "", diagramBold: false, index: result.trainTypes.length }; result.trainTypes.push(currentTrainType); continue }
    if (line === "Dia.") { section = "Dia"; currentDiagram = { name: "", index: result.diagrams.length, kudariCount: 0, noboriCount: 0 }; result.diagrams.push(currentDiagram); diaIndex = currentDiagram.index; continue }
    if (line === "Kudari.") { section = "Kudari"; continue }
    if (line === "Nobori.") { section = "Nobori"; continue }
    if (line === "Ressya.") { currentTrain = { direction: section, diaIndex, typeIndex: null, trainNo: "", unyo: "", timeRaw: "", stations: [], operations: {}, operationLines: [], operationRemarks: [] }; if (section === "Kudari") result.trains.Kudari.push(currentTrain); if (section === "Nobori") result.trains.Nobori.push(currentTrain); continue }

    const equalIndex = line.indexOf("="); if (equalIndex === -1) continue
    const key = line.slice(0, equalIndex), value = line.slice(equalIndex + 1)
    if (key === "FileType") { result.fileType = value; continue }
    if (key === "Rosenmei") { result.railwayName = value; continue }
    if (key === "KudariDiaAlias") { result.downAlias = value; continue }
    if (key === "NoboriDiaAlias") { result.upAlias = value; continue }

    if (section === "Eki" && currentStation) {
      if (key === "Ekimei") currentStation.name = value
      else if (key === "EkimeiJikokuRyaku") currentStation.timeName = value
      else if (key === "EkimeiDiaRyaku") currentStation.diagramName = value
      else if (key === "Ekijikokukeisiki") currentStation.timeFormat = value
      else if (key === "Ekikibo") currentStation.scale = value
      else if (key === "DownMain") currentStation.downMain = value
      else if (key === "UpMain") currentStation.upMain = value
      else if (key === "TrackRyakusyou") currentStation.tracks.push(value)
      continue
    }

    if (section === "Ressyasyubetsu" && currentTrainType) {
      if (key === "Syubetsumei") currentTrainType.name = value
      else if (key === "Ryakusyou") currentTrainType.abbreviation = value
      else if (key === "JikokuhyouMojiColor") {
        const color = String(value || "").trim().replace(/^0x/i, "")
        if (/^[0-9A-Fa-f]{8}$/.test(color)) { currentTrainType.JikokuhyouMojiColor = "#" + color.slice(6, 8) + color.slice(4, 6) + color.slice(2, 4); currentTrainType.trainTypeColor = currentTrainType.JikokuhyouMojiColor }
        else if (/^[0-9A-Fa-f]{6}$/.test(color)) { currentTrainType.JikokuhyouMojiColor = "#" + color; currentTrainType.trainTypeColor = currentTrainType.JikokuhyouMojiColor }
      }
      else if (key === "JikokuhyouBackColor") currentTrainType.JikokuhyouBackColor = String(value || "").trim().replace(/^0x/i, "")
      // ダイヤグラムの線（色・線種・太線）
      else if (key === "DiagramSenColor") currentTrainType.diagramColor = oudColorToHex(value)
      else if (key === "DiagramSenStyle") currentTrainType.diagramStyle = String(value || "").trim()
      else if (key === "DiagramSenIsBold") currentTrainType.diagramBold = String(value || "").trim() === "1"
      continue
    }

    if (section === "Dia" && currentDiagram) { if (key === "DiaName") currentDiagram.name = value; continue }
    if (currentTrain) {
      if (key.startsWith("Operation")) { parseOperationLine(currentTrain, line); continue }
      if (key === "Unyo" || key === "UnYo") { if (!currentTrain.unyo) currentTrain.unyo = value.trim(); continue }
      if (key === "Houkou") { currentTrain.direction = value; continue }
      if (key === "Syubetsu") { currentTrain.typeIndex = Number(value); continue }
      if (key === "Ressyabangou") { currentTrain.trainNo = value; continue }
      if (key === "EkiJikoku") { currentTrain.timeRaw = value; const ekiJikoku = parseEkiJikoku(value); currentTrain.rawTimes = ekiJikoku; currentTrain.stopGuide = ekiJikoku.map((raw, index) => { const stationIndex = section === "Nobori" ? result.stations.length - 1 - index : index; const station = result.stations[stationIndex]; return { name: station?.name || "", timeName: station?.timeName || "", stopType: raw?.stopType ?? "1", isPass: raw?.isPass === true, arrival: raw?.arrival || "", departure: raw?.departure || "", single: raw?.single || "" } }).filter(item => item.name); currentTrain.stations = createStationTimes(result.stations, ekiJikoku, section, currentTrain.operationRemarks); continue }
    }
  }

  for (const direction of ["Kudari", "Nobori"]) for (const train of result.trains[direction]) {
    const type = result.trainTypes[train.typeIndex] || null
    train.type = type?.name || ""; train.typeShort = type?.abbreviation || ""; train.trainTypeColor = type?.JikokuhyouMojiColor || type?.trainTypeColor || ""; train.JikokuhyouMojiColor = type?.JikokuhyouMojiColor || ""; train.JikokuhyouBackColor = type?.JikokuhyouBackColor || ""; train.diagramColor = type?.diagramColor || ""; train.diagramStyle = type?.diagramStyle || ""; train.diagramBold = type?.diagramBold === true
    if (train.stations?.length > 0) train.destination = train.stations[train.stations.length - 1].name
  }
  for (const direction of ["Kudari", "Nobori"]) {
    for (const train of result.trains[direction]) {
      applyCouplingOperations(train)
      applyCouplingContinuations(train)
    }
  }
  // 運用のつながりはダイヤごとに判定する（別のダイヤの列車どうしをつながない）
  const trainsByDia = new Map()
  for (const train of [...result.trains.Kudari, ...result.trains.Nobori]) {
    const key = Number(train.diaIndex) || 0
    if (!trainsByDia.has(key)) trainsByDia.set(key, [])
    trainsByDia.get(key).push(train)
  }
  for (const trains of trainsByDia.values()) {
    linkCoupledContinuationTrains(trains)
    analyzeOperations(trains)
    assignCoupledUnits(trains)
    trains.forEach(train => { delete train.couplingEvents })
  }
  for (const diagram of result.diagrams) {
    const trains = trainsByDia.get(diagram.index) || []
    diagram.kudariCount = trains.filter(train => train.direction === "Kudari" && train.trainNo).length
    diagram.noboriCount = trains.filter(train => train.direction === "Nobori" && train.trainNo).length
  }
  return result
}

// 解析結果から1つのダイヤだけを取り出す（駅・種別は共通、列車はそのダイヤのものだけ）
export function pickDiagram(parsed, diaIndex) {
  const index = Number(diaIndex) || 0
  const diagram = parsed?.diagrams?.find(item => item.index === index) || null
  const only = list => (Array.isArray(list) ? list.filter(train => (Number(train.diaIndex) || 0) === index) : [])
  return {
    ...parsed,
    diaIndex: index,
    diaName: diagram?.name || "",
    diagrams: diagram ? [diagram] : [],
    trains: { Kudari: only(parsed?.trains?.Kudari), Nobori: only(parsed?.trains?.Nobori) }
  }
}

export default parseOud2
