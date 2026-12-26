import test from "node:test"
import assert from "node:assert/strict"
import { eventRosters, methodsOf, proposeAssignments } from "../src/event/assign.js"

const roster = (id, start = 7, end = 8) => ({ id, name: id, start: start * 3600, end: end * 3600 })
const app = (at, wishes = [], extra = {}) => ({ name: "x", at, wishes, ...extra })

test("割り当て案: 希望の順位と、重なったときは申請の早い順", () => {
  const rosters = [roster("a"), roster("b"), roster("c")]
  assert.deepEqual(proposeAssignments(rosters, { p2: app(2, ["a", "b"]), p1: app(1, ["a", "c"]), p3: app(3) }), { a: "p1", b: "p2", c: "p3" })
})

test("割り当て案: 希望が外れても、埋められる行路は全部埋める", () => {
  const rosters = [roster("a"), roster("b", 8, 9)]
  // p1 は a しか乗れないので、a が第1希望の p2 が b にまわる
  assert.deepEqual(proposeAssignments(rosters, { p1: app(2, [], { until: 8 * 3600 }), p2: app(1, ["a"]) }), { a: "p1", b: "p2" })
})

test("割り当て案: 人が余れば遅い申請から補欠、時間の合わない人・指令希望・辞退は入れない", () => {
  assert.deepEqual(proposeAssignments([roster("a")], { p1: app(1), p2: app(2, ["a"]) }), { a: "p1" })
  assert.deepEqual(proposeAssignments([roster("a")], {
    p1: app(1, ["a"], { from: 7.5 * 3600 }), p2: app(2, ["a"], { role: "dispatcher" }), p3: app(3, ["a"], { withdrawn: true }),
  }), {})
  assert.deepEqual(proposeAssignments([], { p1: app(1) }), {})
})

test("割り当て案: 決まっている担当は動かさない", () => {
  const rosters = [roster("a"), roster("b")]
  assert.deepEqual(proposeAssignments(rosters, { p1: app(1, ["a"]), p2: app(2, ["a"]) }, { a: { uid: "p2" } }), { b: "p1" })
})

test("運転会の行路: 出勤・退勤の時刻と本数", () => {
  const trains = { t1: { stations: [{ name: "甲", departure: "700" }, { name: "乙", arrival: "730" }] } }
  const [item] = eventRosters({ r1: { name: "1行路", items: [{ type: "train", trainId: "t1" }] } }, trains)
  assert.equal(item.trainCount, 1)
  assert.deepEqual([item.start, item.end], [7 * 3600, 7.5 * 3600])
  assert.deepEqual(eventRosters(null, null), [])
})

test("割り当ての手段: 保存がなければ既定、あれば選んだものだけ", () => {
  assert.deepEqual(methodsOf({}), { apply: true, choose: false, assign: true })
  assert.deepEqual(methodsOf({ methods: { choose: true } }), { apply: false, choose: true, assign: false })
})
