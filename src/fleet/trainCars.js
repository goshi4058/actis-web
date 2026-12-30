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
  const own = has(train?.unyo) ? [String(train.unyo)] : []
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
