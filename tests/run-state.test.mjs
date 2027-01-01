import test from "node:test"
import assert from "node:assert/strict"
import { alarmTargets, crewLegs, currentLeg, delayText, delaysOf, isNoticeFor, noticeTitle, placeOf, positionAt, timelineOf, trainKeyOf } from "../src/event/runState.js"

const H = 3600
const train = (trainNo, unyo, stops, extra = {}) => ({
  trainNo, unyo, direction: "Kudari",
  stations: stops.map(([name, arrival, departure, pass], rawIndex) => ({ name, arrival, departure, rawIndex, isPass: Boolean(pass), stopType: pass ? "2" : "1" })),
  ...extra,
})
const a = train("701", "01", [["A", "", "700"], ["B", "705", "706"], ["C", "", "708", true], ["D", "712", ""]])
const b = train("702", "01", [["D", "", "715"], ["A", "727", ""]], { direction: "Nobori" })
const c = train("703", "01", [["A", "", "740"], ["D", "752", ""]])

test("列車の位置: 発車前・停車中・駅間・終着、遅れの分だけ後ろにずれる", () => {
  const line = timelineOf(a)
  const at = (sec, delay) => { const p = positionAt(line, sec, delay); return [p.phase, p.next, placeOf(line, p)] }
  assert.deepEqual(at(7 * H - 60), ["before", 0, "A"])
  assert.deepEqual(at(7 * H + 120), ["run", 1, "A〜B"])
  assert.deepEqual(at(7 * H + 330), ["stop", 1, "B"])
  // 次の駅は、通過する C を飛ばして D
  assert.deepEqual(at(7 * H + 400), ["run", 3, "B〜C"])
  assert.deepEqual(at(7 * H + 720), ["done", -1, "D"])
  assert.deepEqual(at(7 * H + 720, 180), ["run", 3, "C〜D"])
})

test("遅れは折返しの列車に伝わり、余裕のあるところで取り戻す", () => {
  const delays = delaysOf([c, a, b], { [trainKeyOf(a)]: { sec: 300 } })
  assert.deepEqual(delays.get("Kudari_701"), { sec: 300, reported: true, cancelled: false })
  // 7:12+5分+折返し1分 = 7:18 → 7:15 発が3分遅れの見込み
  assert.deepEqual(delays.get("Nobori_702"), { sec: 180, reported: false, cancelled: false })
  assert.equal(delays.get("Kudari_703").sec, 0)
  // 報告のある列車は、見込みより報告を使う
  assert.equal(delaysOf([a, b], { Kudari_701: { sec: 300 }, Nobori_702: { sec: 0 } }).get("Nobori_702").sec, 0)
  // 運休の列車からは伝えない
  assert.equal(delaysOf([a, b], { Kudari_701: { sec: 300 } }, { Kudari_701: { cancelled: true } }).get("Nobori_702").sec, 0)
  assert.equal(delayText(59), "定時")
  assert.equal(delayText(180), "3分遅れ")
})

test("乗務員の今の列車: 乗務する区間だけ・遅れている間は今の列車のまま・運休は飛ばす", () => {
  const roster = { items: [
    { type: "train", trainId: "x1", trainNo: "701", startDutyStation: "B", endDutyStation: "D" },
    { type: "train", trainId: "x2", trainNo: "702" },
    { type: "train", trainId: "x3", trainNo: "703" },
  ] }
  const legs = crewLegs(roster, { x1: a, x2: b, x3: c })
  assert.deepEqual(legs.map(leg => [leg.train.trainNo, leg.line[0].name, leg.line.at(-1).name]), [["701", "B", "D"], ["702", "D", "A"], ["703", "A", "D"]])
  const now = (sec, reported, changes) => currentLeg(legs, sec, delaysOf([a, b, c], reported, changes))
  assert.equal(now(7 * H + 600), 0)
  assert.equal(now(7 * H + 780), 1)
  assert.equal(now(7 * H + 780, { Kudari_701: { sec: 180 } }), 0)
  assert.equal(now(7 * H + 780, {}, { Nobori_702: { cancelled: true } }), 2)
  assert.equal(now(9 * H), -1)

  // 防護無線: 走っている列車の担当者だけ。発車まで5分より長い人は入らない
  const duty = { uid: "u", legs }
  assert.equal(alarmTargets([duty], 7 * H + 600, delaysOf([a, b, c]))[0].place, "C〜D")
  assert.equal(alarmTargets([duty], 7 * H + 30 * 60, delaysOf([a, b, c])).length, 0)
})

test("0時をまたぐ列車も続きの時刻で数える", () => {
  const line = timelineOf(train("1", "1", [["A", "", "2350"], ["B", "010", ""]]))
  assert.deepEqual(line.map(stop => stop.dep), [23 * H + 3000, 24 * H + 600])
})

test("通告の相手", () => {
  assert.equal(isNoticeFor({}, ["r1"]), true)
  assert.equal(isNoticeFor({ to: { r1: true } }, ["r1", "r2"]), true)
  assert.equal(isNoticeFor({ to: { r3: true } }, ["r1"]), false)
})

test("通告の見出し", () => {
  assert.equal(noticeTitle({ type: "slow" }), "徐行")
  assert.equal(noticeTitle({ type: "free" }), "連絡")
  assert.equal(noticeTitle({ type: "free", title: "お昼休み" }), "お昼休み")
})
