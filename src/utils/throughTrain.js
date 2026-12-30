// 列車番号が途中で変わっても、お客さまは乗ったまま先へ行ける列車を、1本の列車として扱う（発車標用）。
//   種別変更: 3306（急行 安越行き）→ 安越から 6508（普通 雲谷行き）
//   併合:     6106（普通 井口行き）→ 井口で 5302 につながって高徳へ
// 続きの列車は解析のときに train.through = { trainNo, direction, merged } として付いている（parser/coupling.js）
import { couplingsOf, unitsAt } from "../fleet/trainCars.js"
import { NON_REVENUE } from "./boardColor.js"

const normalize = value => String(value ?? "").replace(/\s/g, "")
const rowsOf = train => (Array.isArray(train?.stations) ? train.stations : [])
const lastOf = list => list[list.length - 1]
const idOf = train => `${train?.direction || ""}/${train?.trainNo || ""}`
const typeOf = train => train?.type || train?.typeShort || "普通"
const NOT_RUNNING = { stopType: "0", isPass: false }

export function throughIndex(trains) {
  const byNo = new Map()
  for (const train of trains) {
    const key = idOf(train)
    if (!byNo.has(key)) byNo.set(key, [])
    byNo.get(key).push(train)
  }
  return byNo
}

// 続きの列車と、そこへ乗り移る行。つながらないデータなら null
function nextOf(train, index) {
  const last = lastOf(rowsOf(train))
  if (!train?.through?.trainNo || !last) return null
  for (const next of index.get(idOf(train.through)) || []) {
    // 回送などになる列車には、乗ったままでは行けない
    if (next === train || NON_REVENUE.test(typeOf(next))) continue
    const at = rowsOf(next).findIndex(row => normalize(row.name) === normalize(last.name) && Number(row.rawIndex) >= Number(last.rawIndex))
    if (at >= 0 && at < next.stations.length - 1) return { next, at, merged: Boolean(train.through.merged) }
  }
  return null
}

/**
 * 終点まで通した列車。続きがなければ元の列車をそのまま返す。
 * 元の列車の終点までの行は番号（位置）が変わらないので、発車する行の番号はそのまま使える。
 *   followMerged: 併合した先まで通すか（ほかの列車から見た一覧では、併合先と二重にならないよう通さない）
 */
export function throughTrain(train, index, { followMerged = true } = {}) {
  let result = null, current = train
  const seen = new Set([train])
  for (;;) {
    const link = nextOf(current, index)
    if (!link || seen.has(link.next) || (link.merged && !followMerged)) break
    const { next, at, merged } = link
    seen.add(next)
    result ||= {
      ...train,
      stations: rowsOf(train).map(row => ({ ...row, runType: runTypeOf(train) })),
      stopGuide: Array.isArray(train.stopGuide) ? [...train.stopGuide] : train.stopGuide,
      couplings: couplingsOf(train),
      parts: [{ from: -Infinity, train }],
      changes: [],
    }
    const last = lastOf(result.stations), entry = next.stations[at]
    const lastRaw = Number(last.rawIndex), entryRaw = Number(entry.rawIndex)

    // 乗り移る駅は、着いた時刻と出る時刻を1つの行にする。分岐駅の別の行なら、着いた行と出る行を並べる
    const leaving = { ...entry, runType: runTypeOf(next) }
    if (entryRaw === lastRaw) result.stations[result.stations.length - 1] = { ...leaving, arrival: last.arrival || last.single }
    else result.stations.push({ ...leaving, arrival: "" })
    result.stations.push(...next.stations.slice(at + 1).map(row => ({ ...row, runType: runTypeOf(next) })))

    if (Array.isArray(result.stopGuide) && Array.isArray(next.stopGuide)) {
      result.stopGuide = next.stopGuide.map((row, raw) => (
        raw <= lastRaw ? result.stopGuide[raw] || row : raw < entryRaw ? { ...row, ...NOT_RUNNING } : row
      ))
    }

    const rest = couplingsOf(next, entryRaw).filter(item => !(item.kind === "join" && item.trainNo === current.trainNo))
    if (merged) {
      const units = unitsAt(next, entryRaw).filter(unyo => !unitsAt(current, lastRaw - 1).includes(unyo))
      result.couplings.push({ kind: "join", rawIndex: entryRaw, station: entry.name, trainNo: next.trainNo, direction: next.direction, end: next.stations[0].name, units })
    }
    result.couplings.push(...rest)
    if (typeOf(next) !== typeOf(current)) result.changes.push({ rawIndex: lastRaw, station: last.name, type: typeOf(next), color: next.trainTypeColor || "" })
    result.parts.push({ from: entryRaw, train: next })
    result.destination = next.destination || lastOf(next.stations).name
    if (result.finalDest) result.finalDest = result.destination
    current = next
  }
  return result || train
}

function runTypeOf(train) {
  return { type: train.type, typeShort: train.typeShort, trainTypeColor: train.trainTypeColor, JikokuhyouMojiColor: train.JikokuhyouMojiColor }
}

/** 続きの列車（6508）を除いて、実際に走る列車1本につき1つにする。待ち合わせ・乗り換えの相手を探すときに使う */
export function physicalTrains(trains, index) {
  const continued = new Set()
  for (const train of trains) {
    const link = nextOf(train, index)
    if (link && !link.merged) continued.add(link.next)
  }
  return trains.filter(train => !continued.has(train)).map(train => throughTrain(train, index, { followMerged: false }))
}

/** 分割先の行先も、番号が変わったあとの終点にする */
export function withFinalEnds(train, index) {
  if (!couplingsOf(train).some(item => item.kind === "split")) return train
  return {
    ...train,
    couplings: couplingsOf(train).map(item => {
      const partner = item.kind === "split" && (index.get(idOf(item)) || [])[0]
      return partner ? { ...item, end: throughTrain(partner, index).destination || item.end } : item
    }),
  }
}

/** その駅を出るときの編成（通した列車では、そのとき走っている番号の列車の編成） */
export function throughUnitsAt(train, rawIndex) {
  const part = train.parts ? lastOf(train.parts.filter(item => item.from <= Number(rawIndex))) : null
  return unitsAt(part ? part.train : train, rawIndex)
}
