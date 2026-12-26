// 運転会の行路の割り当て案（申請の希望・参加できる時間・申請順から作る）。画面にも Firebase にも依存しない
import { analyzeRoster } from "../utils/rosterCalc.js"

// 割り当ての手段。主催者が使うものを選ぶ（いくつでも同時に使える）
export const METHODS = [
  { key: "apply", label: "申請から割り当て", note: "希望の行路と参加できる時間を聞き、割り当て案を自動で作ります" },
  { key: "choose", label: "参加者が選ぶ", note: "空いている行路を、参加者が早い者勝ちで選びます" },
  { key: "assign", label: "主催者が割り当て", note: "主催者と指令が、行路ごとに担当者を決めます" },
]
export const DEFAULT_METHODS = { apply: true, choose: false, assign: true }

export function methodsOf(meta) {
  const saved = meta?.methods
  if (!saved) return DEFAULT_METHODS
  return { apply: saved.apply === true, choose: saved.choose === true, assign: saved.assign === true }
}

export const listOf = value => (Array.isArray(value) ? value : Object.values(value || {})).filter(Boolean)

// 行路の一覧（名前順）。start・end は秒（4:00 始まり）
export function eventRosters(crewRosters, trains) {
  const trainsById = new Map(Object.entries(trains || {}).flatMap(([id, train]) => [[id, { id, ...train }], [String(train?.id ?? id), { id, ...train }]]))
  return Object.entries(crewRosters || {})
    .map(([id, roster]) => {
      const { stats } = analyzeRoster(roster || {}, trainsById)
      return {
        id,
        name: String(roster?.name || "名称未設定"),
        start: stats.dutyStart === null ? null : stats.dutyStart * 60,
        end: stats.dutyEnd === null ? null : stats.dutyEnd * 60,
        trainCount: stats.trainCount,
        startStation: stats.startStation,
        endStation: stats.endStation,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, "ja", { numeric: true }))
}

// 参加できる時間に行路が収まっているか（時刻のわからない行路は収まる扱い）
export function fitsTime(roster, application) {
  const from = application?.from ?? null
  const until = application?.until ?? null
  return (from === null || roster.start === null || roster.start >= from)
    && (until === null || roster.end === null || roster.end <= until)
}

export function isActive(application) {
  return Boolean(application) && application.withdrawn !== true
}

// 申請が早い順
export function sortApplications(applications) {
  return Object.entries(applications || {})
    .map(([uid, item]) => ({ uid, ...item, wishes: listOf(item?.wishes) }))
    .sort((a, b) => (a.at || 0) - (b.at || 0) || a.uid.localeCompare(b.uid))
}

const NEVER = 1e9

// 費用の合計が最小になる組み合わせ（ハンガリアン法）。行の数 ≦ 列の数。各行の列番号を返す
function minCostMatch(cost) {
  const n = cost.length
  const m = cost[0]?.length || 0
  const u = new Array(n + 1).fill(0)
  const v = new Array(m + 1).fill(0)
  const rowOf = new Array(m + 1).fill(0)
  const way = new Array(m + 1).fill(0)
  for (let i = 1; i <= n; i++) {
    rowOf[0] = i
    let column = 0
    const best = new Array(m + 1).fill(Infinity)
    const used = new Array(m + 1).fill(false)
    do {
      used[column] = true
      const row = rowOf[column]
      let delta = Infinity
      let next = 0
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue
        const value = cost[row - 1][j - 1] - u[row] - v[j]
        if (value < best[j]) {
          best[j] = value
          way[j] = column
        }
        if (best[j] < delta) {
          delta = best[j]
          next = j
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[rowOf[j]] += delta
          v[j] -= delta
        } else best[j] -= delta
      }
      column = next
    } while (rowOf[column] !== 0)
    while (column) {
      rowOf[column] = rowOf[way[column]]
      column = way[column]
    }
  }
  const result = new Array(n).fill(-1)
  for (let j = 1; j <= m; j++) if (rowOf[j]) result[rowOf[j] - 1] = j - 1
  return result
}

/**
 * 割り当て案 { 行路ID: uid } を作る。すでに決まっている分（assignments）は動かさない。
 * 1. なるべく多くの行路を埋める  2. 人が余るときは早く申請した人を優先
 * 3. 全体で希望がいちばん多く通る組み合わせにする（同じなら早く申請した人の希望を優先）
 * 参加できる時間に収まらない行路には割り当てない。指令だけを希望した人は除く
 */
export function proposeAssignments(rosters, applications, assignments = {}) {
  const busy = new Set(Object.values(assignments).map(item => item?.uid).filter(Boolean))
  const open = rosters.filter(roster => !assignments[roster.id]?.uid)
  const people = sortApplications(applications).filter(item => isActive(item) && item.role !== "dispatcher" && !busy.has(item.uid))
  if (!open.length || !people.length) return {}

  const cost = people.map((person, rank) => {
    const early = people.length - rank
    const row = open.map(roster => {
      if (!fitsTime(roster, person)) return NEVER
      const wish = person.wishes.indexOf(roster.id)
      // 希望なし（おまかせ）はどこでも同じ。希望があるのに外れるのがいちばん重い
      const weight = wish >= 0 ? wish : person.wishes.length ? 10 : 3
      return weight * (1 + early * 0.001)
    })
    // 後ろの列は「割り当てなし」。早く申請した人ほど外れにくい
    return [...row, ...people.map(() => 1e6 + early * 1000)]
  })

  const result = {}
  minCostMatch(cost).forEach((column, index) => {
    if (column >= 0 && column < open.length && cost[index][column] < NEVER) result[open[column].id] = people[index].uid
  })
  return result
}
