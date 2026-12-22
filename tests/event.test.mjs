import test from "node:test"
import assert from "node:assert/strict"
import { daySec, defaultWindow, diaSecAt, formatDia, formatSpan, toTimeValue, trainsRange } from "../src/event/eventClock.js"

const train = (...times) => ({ stations: times.map(([arrival, departure]) => ({ arrival, departure })) })

test("運転会の時計: 開始前と終了後は止まり、運転中だけ進む", () => {
  const at = 1_000_000
  assert.equal(diaSecAt({ state: "ready", diaSec: 25200, at }, at + 60000), 25200)
  assert.equal(diaSecAt({ state: "running", diaSec: 25200, at }, at + 60000), 25260)
  assert.equal(diaSecAt({ state: "ended", diaSec: 25260, at }, at + 60000), 25260)
  // 端末の時計が遅れていても、開始時刻より前には戻らない
  assert.equal(diaSecAt({ state: "running", diaSec: 25200, at }, at - 3000), 25200)
  assert.equal(diaSecAt(null, at), null)
})

test("運転会の時計: 4:00 より前は前日の続きとして数える", () => {
  assert.equal(daySec("400"), 4 * 3600)
  assert.equal(daySec("0:30"), 24.5 * 3600)
  assert.equal(daySec(""), -1)
  assert.equal(formatDia(24.5 * 3600), "0:30:00")
  assert.equal(toTimeValue(7 * 3600 + 5), "07:00:05")
})

test("運転会の時間帯: 最初の列車から最後の列車まで（日付をまたぐ列車も）", () => {
  const trains = [train(["", "710"], ["750", ""]), train(["", "35000"], ["41000", ""])]
  assert.deepEqual(trainsRange(trains), { start: 7 * 3600 + 600, end: 28 * 3600 + 600 })
  assert.deepEqual(defaultWindow([train(["", "712"], ["93030", ""])]), { start: 7 * 3600 + 300, end: 9 * 3600 + 31 * 60 })
  assert.equal(defaultWindow([{ stations: [] }]), null)
  assert.equal(formatSpan(8700), "2時間25分")
})
