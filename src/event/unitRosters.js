// 行路のないダイヤの運転会で、行路の代わりに使う「運用ごとの担当」。行路（crewRosters）と同じ形にするので、
// 申請・割り当て・乗務員画面・指令画面・スタフは行路と同じように動く。保存はしない（読むたびにダイヤから作る）
import { rosterItems } from "../utils/rosterCalc.js"
import { trainNoKey } from "../utils/trainId.js"
import { timelineOf } from "./runState.js"

const unitOf = value => {
  const unit = String(value ?? "").trim()
  return unit && unit !== "運用未設定" ? unit : ""
}
const listOf = value => (Array.isArray(value) ? value : Object.values(value || {})).filter(Boolean)
const has = value => value !== undefined && value !== null

/** 列車の入った行路が1つでもあるか */
export function hasRosters(crewRosters) {
  return Object.values(crewRosters || {}).some(roster => rosterItems(roster).some(item => item.type === "train"))
}

/**
 * 運用ごとの担当 { "unit_01": { name: "01運用", items } }。
 * - 併結: 本体（列車の運用）の担当が運転し、つながっている運用の担当は coupled（運転しない）。
 *   本体が途中で切り離されたら、その駅から先は残った編成の担当が運転する
 * - 運用のない列車は、折返しのつながりごと（「701列車から」）
 */
export function unitRosters(trains) {
  const groups = new Map() // 名前 → [{ sec, item }]
  const add = (name, sec, item) => {
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push({ sec, item })
  }
  const list = Object.entries(trains || {})
    .map(([id, train]) => ({ ...train, id: String(train?.id || id) }))
    .map(train => ({ train, line: timelineOf(train) }))
    .filter(item => item.line.length > 1)
    .sort((a, b) => a.line[0].dep - b.line[0].dep)

  const chainName = new Map() // 列車番号 → つながりの名前
  for (const { train, line } of list) {
    const raw = stop => Number(train.stations[stop.index]?.rawIndex)
    // rawIndex の駅（分岐駅は2行を1駅にまとめてあるので、その駅以降で最初のもの）
    const stopAt = index => (has(index) ? Math.max(0, line.findLastIndex(stop => raw(stop) <= Number(index))) : null)
    const item = (from, to, extra = {}) => ({
      type: "train", trainId: train.id, trainNo: String(train.trainNo || ""),
      startDutyStation: from === 0 ? "" : line[from].name,
      endDutyStation: to === line.length - 1 ? "" : line[to].name,
      ...extra,
    })
    const end = line.length - 1
    const main = unitOf(train.unyo)
    if (!main) {
      const no = String(train.trainNo || "")
      const name = chainName.get(no) || `${no}列車`
      if (train.nextTrainNo) chainName.set(String(train.nextTrainNo), name)
      add(name, line[0].dep, item(0, end))
      continue
    }
    const cut = stopAt(train.unyoToIndex) ?? end
    if (cut > 0) add(`${main}運用`, line[0].dep, item(0, cut))
    const coupled = listOf(train.coupledUnits).map(unit => ({
      name: unitOf(unit.unyo), from: stopAt(unit.fromIndex) ?? 0, to: stopAt(unit.toIndex) ?? end,
    })).filter(unit => unit.name && unit.to > unit.from)
    // 本体が離れたあとを運転する編成
    const driver = cut < end ? coupled.find(unit => unit.from <= cut && unit.to > cut) : null
    for (const unit of coupled) {
      const ride = unit === driver ? cut : unit.to
      if (ride > unit.from) add(`${unit.name}運用`, line[unit.from].dep, item(unit.from, ride, { deadhead: true, coupled: true }))
      if (unit === driver) add(`${unit.name}運用`, line[cut].dep, item(cut, unit.to))
    }
  }
  return Object.fromEntries([...groups].map(([name, entries]) => [
    `unit_${trainNoKey(name)}`,
    { name, items: entries.sort((a, b) => a.sec - b.sec).map(entry => entry.item) },
  ]))
}
