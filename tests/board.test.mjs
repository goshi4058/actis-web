// 発車標: 案内に使わない駅（信号場・車庫）と、0時をまたぐ待避・接続
import test from "node:test"
import assert from "node:assert/strict"
import { getWaitAndConnectionRelations } from "../src/utils/trainRelations.js"
import { terminalTransfers } from "../src/utils/boardRoutes.js"
import { flapDeck, flapFramesOf, withMissing } from "../src/utils/flapFrames.js"
import { deckOf, flipPath } from "../src/utils/flapDeck.js"
import { hiddenStations, isOperationalName, passengerTrain, setStationHidden } from "../src/utils/passengerStations.js"

const row = (name, arrival, departure, rawIndex = 0, stopType = "1") => ({ name, arrival, departure, single: "", rawIndex, stopType, isPass: stopType === "2" })
const train = (id, stations, extra = {}) => ({ id, trainNo: id, type: "普通", direction: "Kudari", destination: stations.at(-1).name, stations, stopGuide: stations.map(item => ({ ...item })), ...extra })
const kinds = (a, b) => (getWaitAndConnectionRelations(a, [a, b])["中町"] || []).map(item => item.kind)
const at = (id, arrival, departure, stopType) => train(id, [row("中町", arrival, departure, 0, stopType)])

test("0時をまたいで停車する終電を、朝の列車が待避していることにしない", () => {
  assert.deepEqual(kinds(at("始発", "510", "511"), at("終電", "2358", "002")), [])
  assert.deepEqual(kinds(at("昼", "1210", "1212"), at("終電", "2358", "002")), [])
})

test("夜をまたいで停まっていた列車と終電・始発は待避・接続にしない", () => {
  assert.deepEqual(kinds(at("始発", "010", "500"), at("終電", "020", "021")), [])
  assert.deepEqual(kinds(at("始発", "2350", "500"), at("終電", "005", "006")), [])
  assert.deepEqual(kinds(at("終電", "020", "021"), at("始発", "010", "500")), [])
})

test("0時をまたぐ本物の待避・接続は出す", () => {
  assert.deepEqual(kinds(at("普通", "2358", "004"), at("快速", "", "001", "2")), ["wait-pass"])
  assert.deepEqual(kinds(at("普通", "2356", "003"), at("快速", "2359", "001")), ["wait"])
  assert.deepEqual(kinds(at("快速", "2359", "2359"), at("普通", "2358", "002")), ["connection"])
})

test("昼間の待避・接続はこれまでどおり", () => {
  assert.deepEqual(kinds(at("普通", "1000", "1005"), at("快速", "1002", "1003")), ["wait"])
  assert.deepEqual(kinds(at("普通", "1000", "1005"), at("快速", "1010", "1011")), [])
  assert.deepEqual(kinds(at("快速", "1002", "1003"), at("普通", "1000", "1005")), ["connection"])
})

test("駅名の終わりから信号場・車庫を見分ける", () => {
  for (const name of ["東山信号場", "織本車庫", "神塚 検車区", "南（信）"]) assert.ok(isOperationalName(name), name)
  for (const name of ["織本車庫前", "車庫前", "信号場前", "織本"]) assert.ok(!isOperationalName(name), name)
})

test("設定は推定と違うものだけ残る", () => {
  const empty = { hide: [], show: [] }
  const shown = setStationHidden(empty, "織本車庫", false)
  assert.deepEqual(shown, { hide: [], show: ["織本車庫"] })
  assert.equal(hiddenStations(["織本車庫"], shown).size, 0)
  assert.deepEqual(setStationHidden(shown, "織本車庫", true), empty)
  assert.deepEqual([...hiddenStations(["織本", "臨時"], setStationHidden(empty, "臨時", true))], ["臨時"])
})

test("車庫行きは最後に停まる旅客駅が行先・終着になる", () => {
  const hidden = hiddenStations(["東山信号場", "織本車庫"])
  const source = train("1", [row("甲", "", "600", 0), row("東山信号場", "603", "605", 1), row("乙", "608", "609", 2), row("丙", "", "611", 3, "2"), row("織本車庫", "615", "", 4)])
  const view = passengerTrain(source, hidden)
  assert.deepEqual(view.stations.map(item => item.name), ["甲", "乙"])
  assert.equal(view.destination, "乙")
  assert.equal(view.stations[1].departure, "")
  assert.deepEqual(view.stopGuide.map(item => item.stopType), ["1", "0", "1", "0", "0"])
  assert.equal(source.destination, "織本車庫")
})

test("車庫始発は最初の旅客駅が始発、途中の信号場だけなら始発・終着は変えない", () => {
  const hidden = hiddenStations(["東山信号場", "織本車庫"])
  const fromDepot = passengerTrain(train("2", [row("織本車庫", "", "500", 0), row("甲", "503", "510", 1), row("乙", "515", "", 2)]), hidden)
  assert.equal(fromDepot.stations[0].name, "甲")
  assert.equal(fromDepot.stations[0].arrival, "")
  const plain = train("3", [row("甲", "", "600", 0), row("乙", "605", "", 1)])
  assert.equal(passengerTrain(plain, hidden), plain)
})

test("終点での乗り換え: 始発だけ・折返しは除く・時間内・方面ごとに早い1本・0時またぎ", () => {
  const arriving = train("着", [row("甲", "", "2340"), row("丙", "2355", "")])
  const from = (id, time, ...names) => train(id, names.map((name, i) => (i ? row(name, "100", "") : row(name, "", time))))
  const list = [
    arriving,
    from("支線", "003", "丙", "丁"),
    from("支線の次", "008", "丙", "丁"),
    from("折返し", "001", "丙", "甲"),
    from("遅い", "030", "丙", "戊"),
    from("前に出た", "2350", "丙", "己"),
    from("途中駅", "002", "乙", "丙", "庚"),
  ]
  assert.deepEqual(terminalTransfers(arriving, list, () => null, 15).map(item => item.train.id), ["支線"])
  assert.deepEqual(terminalTransfers(arriving, list, () => null, 60).map(item => item.train.id), ["支線", "遅い"])
})

test("パタパタ: 札は順番にめくり、一周し、多すぎるときは飛ばし、必ず目的の札で止まる", () => {
  const deck = deckOf(["普通", "急行", "普通", "", "特急"])
  assert.deepEqual(deck, ["", "普通", "急行", "特急"])
  assert.deepEqual(flipPath(deck, "", "急行"), ["普通", "急行"])
  assert.deepEqual(flipPath(deck, "急行", "普通"), ["特急", "", "普通"])
  assert.deepEqual(flipPath(deck, "急行", "急行"), [])
  assert.deepEqual(flipPath(deck, "前の駅の札", "普通"), ["", "普通"])
  assert.deepEqual(flipPath(deck, "急行", "札にない"), ["札にない"])
  const long = deckOf(Array.from({ length: 40 }, (_, i) => `駅${i}`))
  const path = flipPath(long, "", "駅39")
  assert.equal(path.length, 12)
  assert.equal(path.at(-1), "駅39")
})

test("パタパタのコマ: 設定なしはその駅の札だけ、設定ありは設定の順・文字・色、増えた行先は最後、壊れた値は捨てる", () => {
  assert.deepEqual(flapDeck([], ["甲", "乙", "甲"]).deck, ["", "甲", "乙"])
  const { dest } = flapFramesOf({ flap: { dest: { 0: { key: "乙", label: "乙方面", bg: "#112233" }, 1: { key: "extra:1", label: "団体", extra: true }, 2: { key: "乙" }, 3: { label: "名前なし" }, 4: { key: "甲", fg: "red" }, 5: { key: "extra:2", label: " ", extra: true } } } })
  assert.deepEqual(dest.map(frame => frame.key), ["乙", "extra:1", "甲", "extra:2"])
  const result = flapDeck(dest, ["甲", "丙"], { 甲: { color: "#ffffff", backgroundColor: "#ff0000" } })
  assert.deepEqual(result.deck, ["", "乙", "extra:1", "甲", "extra:2", "丙"])
  assert.equal(result.labels["乙"], "乙方面")
  assert.equal(result.labels["extra:1"], "団体")
  assert.equal(result.styles["乙"].backgroundColor, "#112233")
  assert.equal(result.styles["甲"].backgroundColor, "#ff0000")
  assert.deepEqual(withMissing([{ key: "乙" }], ["甲", "乙"]).map(frame => frame.key), ["乙", "甲"])
})

test("パタパタのコマ: 空白のコマを足せて、文字を空にした種別・行先も空白の札になる", () => {
  const { dest } = flapFramesOf({ flap: { dest: [{ key: "甲", label: "" }, { key: "extra:1", label: "", extra: true, bg: "#ffffff" }] } })
  const result = flapDeck(dest, ["甲", "乙"])
  assert.deepEqual(result.deck, ["", "甲", "extra:1", "乙"])
  assert.deepEqual(result.labels, { 甲: "", "extra:1": "", 乙: "乙" })
  assert.equal(result.styles["extra:1"].backgroundColor, "#ffffff")
})
