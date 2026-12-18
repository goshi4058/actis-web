// 編成表（形式・編成）と運用への割り当ての計算。画面を持たない純粋な関数だけ。
//
// 保存先（Firebase）
//   users/{uid}/fleets/{fleetKey}            編成表。fleetKey はダイヤのグループ（groupId）か、データセットID
//     series/{seriesId}   形式 { name, color, numbering: "first"|"last", step, order, variants: { [variantId]: { cars, positions: [{ type, base }] } } }
//     formations/{id}     編成 { seriesId, variantId, ordinal, number?, carNumbers?, depot?, note?, createdAt }
//   users/{uid}/datasets/{datasetId}/fleetAssign/{運番のキー} = 編成ID（運用に固定で充てる）
//   users/{uid}/datasets/{datasetId}/opCars/{運番のキー}      = 運用の両数（任意）
// 割り当てを運用の中に書かず別の表にしているのは、あとで「日ごとの充当」を上書きとして重ねられるようにするため。

export const SERIES_COLORS = ["#1f5fae", "#1f8a70", "#d9930d", "#c2410c", "#7c3aed", "#0891b2", "#be185d", "#4d5c68"]

// Firebase のキーに使えない文字（. # $ / [ ]）を避ける
export function opKey(operation) {
  return encodeURIComponent(String(operation)).replace(/\./g, "%2E")
}

export function fleetKeyOf(dataset) {
  return dataset?.groupId || dataset?.id || ""
}

export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function sortedSeries(fleet) {
  return Object.entries(fleet?.series || {})
    .map(([id, series]) => ({ id, ...series }))
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.name).localeCompare(String(b.name), "ja"))
}

export function variantsOf(series) {
  return Object.entries(series?.variants || {})
    .map(([id, variant]) => ({ id, ...variant, positions: Array.isArray(variant.positions) ? variant.positions : [] }))
    .sort((a, b) => (Number(b.cars) || 0) - (Number(a.cars) || 0))
}

// 1両ごとの手入力の車番（号車の順。"" は自動）。
// 保存は carNumbers に「手で入れた号車だけ」の形（{ "2": "モハ1105" } や配列）で持つ
export function manualCars(formation, cars) {
  const stored = formation?.carNumbers
  return Array.from({ length: cars }, (_, index) => {
    const value = stored && typeof stored === "object" ? stored[index] : null
    return value ? String(value) : ""
  })
}

// 号車ごとの車両番号（例 クハ1001）。1両ごとに、手で入れた車番があればそちら、なければ番台から自動
export function carNumbers(series, variant, formation) {
  const cars = Number(variant?.cars) || 0
  const stored = formation?.carNumbers
  const manual = stored && typeof stored === "object" ? stored : null
  const step = Number(series?.step) || 1
  const ordinal = Number(formation?.ordinal) || 1
  return Array.from({ length: cars }, (_, index) => {
    if (manual?.[index]) return String(manual[index])
    const position = variant?.positions?.[index] || {}
    const base = Number(position.base)
    const number = Number.isFinite(base) ? base + ordinal * step : ""
    return `${position.type || ""}${number}`
  })
}

function digitsOf(text) {
  const match = String(text || "").match(/(\d+)\D*$/)
  return match ? match[1] : ""
}

// 編成番号（例 1001F）。手で付けた番号があればそちら
export function formationNumber(series, variant, formation) {
  if (formation?.number) return String(formation.number)
  const numbers = carNumbers(series, variant, formation)
  const pick = series?.numbering === "last" ? numbers[numbers.length - 1] : numbers[0]
  const digits = digitsOf(pick)
  return digits ? `${digits}F` : `${series?.name || "編成"}-${formation?.ordinal || "?"}`
}

// 編成の一覧（表示用の値を付けて）
export function formationList(fleet) {
  const series = fleet?.series || {}
  return Object.entries(fleet?.formations || {})
    .map(([id, formation]) => {
      const owner = series[formation.seriesId] || null
      const variant = owner?.variants?.[formation.variantId] || null
      return {
        id,
        ...formation,
        series: owner,
        variant,
        cars: Number(variant?.cars) || 0,
        label: formationNumber(owner, variant, formation),
        numbers: carNumbers(owner, variant, formation),
        manual: manualCars(formation, Number(variant?.cars) || 0).map(Boolean),
        color: owner?.color || "#4d5c68",
      }
    })
    .sort((a, b) =>
      (Number(a.series?.order) || 0) - (Number(b.series?.order) || 0) ||
      String(a.series?.name || "").localeCompare(String(b.series?.name || ""), "ja") ||
      b.cars - a.cars ||
      (Number(a.ordinal) || 0) - (Number(b.ordinal) || 0))
}

// 同じ編成番号・同じ車両番号の重なり → 編成ID の集合
export function duplicateFormations(list) {
  const seen = new Map()
  const duplicate = new Set()
  const mark = (key, id) => {
    if (seen.has(key)) { duplicate.add(id); duplicate.add(seen.get(key)) }
    else seen.set(key, id)
  }
  list.forEach(formation => {
    mark(`F|${formation.label}`, formation.id)
    formation.numbers.forEach(number => { if (/\d/.test(number)) mark(`C|${number}`, formation.id) })
  })
  return duplicate
}

// 形式・両数ごとの次の編成（何編成目）
export function nextOrdinal(fleet, seriesId, variantId) {
  const used = Object.values(fleet?.formations || {})
    .filter(formation => formation.seriesId === seriesId && formation.variantId === variantId)
    .map(formation => Number(formation.ordinal) || 0)
  return used.length ? Math.max(...used) + 1 : 1
}

// 表示する両数: 編成が割り当てられていれば編成の両数、なければ運用の両数、どちらもなければ未定
export function displayCars(formation, opCars) {
  if (formation?.cars) return { cars: formation.cars, from: "編成" }
  if (Number(opCars) > 0) return { cars: Number(opCars), from: "運用" }
  return { cars: null, from: "未定" }
}

/**
 * 確認が必要なところ。
 * operations = [{ name, start, end }]（start・end は分。日付またぎ補正済み）
 * assign = { [opKey]: formationId }, opCars = { [opKey]: n }
 */
export function assignmentIssues({ operations, formations, assign, opCars }) {
  const byId = new Map(formations.map(formation => [formation.id, formation]))
  const issues = []
  const used = new Map()
  for (const operation of operations) {
    const key = opKey(operation.name)
    const formation = byId.get(assign?.[key])
    if (assign?.[key] && !formation) {
      issues.push({ level: "warn", kind: "missing", op: operation.name, message: `運用 ${operation.name}: 割り当てた編成が編成表にありません` })
      continue
    }
    if (!formation) continue
    const cars = Number(opCars?.[key]) || 0
    if (cars && formation.cars && cars !== formation.cars) {
      issues.push({ level: "warn", kind: "cars", op: operation.name, message: `運用 ${operation.name}: 運用は ${cars} 両、${formation.label} は ${formation.cars} 両です` })
    }
    if (!used.has(formation.id)) used.set(formation.id, [])
    used.get(formation.id).push(operation)
  }
  for (const [id, list] of used) {
    const sorted = [...list].sort((a, b) => a.start - b.start)
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[j].start < sorted[i].end) {
          issues.push({ level: "error", kind: "overlap", op: sorted[j].name, message: `${byId.get(id).label} が、時間の重なる運用 ${sorted[i].name} と ${sorted[j].name} の両方に入っています` })
        }
      }
    }
  }
  const unassigned = operations.filter(operation => !byId.has(assign?.[opKey(operation.name)])).length
  return { issues, unassigned }
}

/**
 * 空いている編成を、まだ編成のない運用に順に割り当てる（両数が決まっている運用は同じ両数の編成から）
 * 戻り値: { [opKey]: formationId }（新しく割り当てる分だけ）
 */
export function autoAssign({ operations, formations, assign, opCars }) {
  const taken = new Set(Object.values(assign || {}))
  const free = formations.filter(formation => !taken.has(formation.id))
  const result = {}
  const sorted = [...operations].sort((a, b) => a.start - b.start)
  for (const operation of sorted) {
    const key = opKey(operation.name)
    if (assign?.[key]) continue
    const cars = Number(opCars?.[key]) || 0
    const index = free.findIndex(formation => !cars || formation.cars === cars)
    if (index === -1) continue
    result[key] = free[index].id
    free.splice(index, 1)
  }
  return result
}
