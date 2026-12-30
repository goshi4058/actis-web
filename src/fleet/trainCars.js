// 増結・解結を含めた、列車の両数。運用ごとの両数（編成表の割り当て、なければ運用の両数）を、
// その区間で併結している運用の分だけ足す。画面も Firebase も使わない
import { displayCars, formationList, opKey } from "./fleetModel.js"

const has = value => value !== null && value !== undefined && value !== ""

// 併結している運用（増結車）。{ unyo, from, to } の from・to は rawIndex（始発から・終着までは null）
export function coupledUnitsOf(train) {
  const list = Array.isArray(train?.coupledUnits) ? train.coupledUnits : Object.values(train?.coupledUnits || {})
  return list.filter(unit => unit?.unyo).map(unit => ({
    unyo: String(unit.unyo),
    from: has(unit.fromIndex) ? Number(unit.fromIndex) : null,
    to: has(unit.toIndex) ? Number(unit.toIndex) : null,
  }))
}

// その駅を発車するときに、つながっている運用（本体が先）
export function unitsAt(train, rawIndex) {
  const at = Number(rawIndex)
  // 本体の運用が途中で切り離されたあとは、残りの編成だけ
  const own = has(train?.unyo) && !(has(train.unyoToIndex) && Number(train.unyoToIndex) <= at) ? [String(train.unyo)] : []
  return [...own, ...coupledUnitsOf(train)
    .filter(unit => (unit.from === null || unit.from <= at) && (unit.to === null || at < unit.to))
    .map(unit => unit.unyo)]
}

/**
 * 運番 → 両数（わからなければ null）を返す関数を作る。
 * fleet・assign は編成表と割り当て（読めない共有ダイヤでは空でよい）、opCars は運用の両数
 */
export function carsLookup({ fleet, assign, opCars }) {
  const formations = new Map(formationList(fleet).map(item => [item.id, item]))
  return operation => {
    const key = opKey(operation)
    return displayCars(formations.get(assign?.[key]) || null, opCars?.[key]).cars
  }
}

// その駅を発車するときの両数。つながっている運用のどれかの両数がわからなければ null（少ない数を出さない）
export function carsAt(train, rawIndex, carsOf) {
  const units = unitsAt(train, rawIndex)
  if (!units.length) return null
  let total = 0
  for (const unit of units) {
    const cars = carsOf(unit)
    if (!cars) return null
    total += cars
  }
  return total
}

/**
 * 両数の変わり方。[{ from: 駅名, cars }]（同じ両数が続く間はまとめる。わからない区間は cars: null）
 * 4両で走り、織本で4両増結する列車なら [{ from: 久野山, cars: 4 }, { from: 織本, cars: 8 }]
 */
export function carsPlan(train, carsOf) {
  const rows = Array.isArray(train?.stations) ? train.stations : []
  const plan = []
  rows.slice(0, -1).forEach(row => {
    const cars = carsAt(train, row.rawIndex, carsOf)
    if (!plan.length || plan[plan.length - 1].cars !== cars) plan.push({ from: row.name, cars })
  })
  return plan
}

const listOf = value => (Array.isArray(value) ? value : Object.values(value || {})).filter(Boolean)

// この列車から分かれる・この列車に併合する列車（fromIndex を渡すと、その駅から先のものだけ）
export function couplingsOf(train, fromIndex = null) {
  return listOf(train?.couplings)
    .filter(item => fromIndex === null || Number(item.rawIndex) >= Number(fromIndex))
    .map(item => ({ ...item, units: listOf(item.units) }))
}

// 分割先も含めた行先（久野山・宮之橋）。fromIndex より先で分かれる列車だけ（分かれる駅では、分割先は別の列車として出る）
export function branchDestinations(train, fromIndex) {
  return [...new Set(couplingsOf(train, fromIndex)
    .filter(item => item.kind === "split" && item.end && Number(item.rawIndex) > Number(fromIndex)).map(item => item.end))]
}

// 編成（運番の一覧）の両数の合計。わからないものがあれば null
export function carsOfUnits(units, carsOf) {
  if (!units.length) return null
  const cars = units.map(carsOf)
  return cars.every(Boolean) ? cars.reduce((sum, value) => sum + value, 0) : null
}
