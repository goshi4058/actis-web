import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import parseOud2 from "../src/parser/oud2Parser.js"
import { packTrain } from "../src/data/trainCodec.js"
import { passengerCouplings } from "../src/fleet/trainCars.js"
import { getWaitAndConnectionRelations } from "../src/utils/trainRelations.js"
import { physicalTrains, throughIndex, throughTrain, throughUnitsAt } from "../src/utils/throughTrain.js"

const base = readFileSync(new URL("./fixtures/branch.oud2", import.meta.url), "utf8")
const edit = (text, no, lines, row, type) => text.replace(
  new RegExp(`(Syubetsu=)(\\d+)(\\r?\\nRessyabangou=${no}\\r?\\n)(EkiJikoku=.*)`),
  (_, a, kind, b, times) => `${a}${type ?? kind}${b}${row ? `EkiJikoku=${row}` : times}\n${lines.join("\n")}`
)
const read = text => {
  const { trains } = parseOud2(text, "through.oud2")
  const list = [...trains.Kudari, ...trains.Nobori]
  return { list, index: throughIndex(list), find: no => list.find(train => train.trainNo === no) }
}
// 701（神塚市→織本）が、織本で 731（宮之橋行き）に番号と種別が変わる
const make = mode => read(edit(edit(base,
  "701", ["Operation3B=3/650$/01", `Operation6A=5/$${mode}`], ",,,1;700$1,1;705/706$1,1;710/711$1,1;715/$0"),
  "731", ["Operation8B=5/$"], ",,,,,,,,1;718$0,1;724/$0"))

test("種別変更で番号が変わる列車は、その先の終点まで1本にする", () => {
  const { find, index } = make(1)
  assert.deepEqual(find("701").through, { trainNo: "731", direction: "Kudari", merged: false })
  const whole = throughTrain(find("701"), index)
  assert.equal(whole.destination, "宮之橋")
  assert.deepEqual(whole.stations.map(row => row.rawIndex), [3, 4, 5, 6, 8, 9])
  assert.equal(whole.stations[0].departure, find("701").stations[0].departure)
  assert.deepEqual(whole.changes.map(item => item.station), find("701").type === find("731").type ? [] : ["織本"])
  // 元の列車は書き換えない
  assert.equal(find("701").destination, "織本")
  assert.equal(find("701").stations.length, 4)
})

test("別列車（折返し）への接続では、先まで通さない", () => {
  const { find, index } = make(0)
  assert.equal(find("701").through, undefined)
  assert.equal(throughTrain(find("701"), index), find("701"))
})

test("続きの列車を二重に数えず、自分の続きへの乗り換えも出さない", () => {
  const { list, find, index } = make(1)
  const others = physicalTrains(list, index)
  assert.equal(others.length, list.length - 1)
  assert.ok(!others.includes(find("731")))
  for (const train of [throughTrain(find("701"), index), find("731")]) {
    const relations = Object.values(getWaitAndConnectionRelations(train, others)).flat()
    assert.ok(relations.every(item => !["701", "731"].includes(item.trainNo)))
  }
})

test("併合する列車は、併合先の終点まで。相手から見た連結として案内する", () => {
  const { find, index } = read(edit(edit(base,
    "602", ["Operation2B=3/625$/01", "Operation3A=1/0$640", "Operation3A.0B=5/$"]),
    "632", ["Operation0B=3/620$/71", "Operation1A=5/$2"], "1;/630$0,1;636/$2"))
  assert.equal(find("632").through.merged, true)
  const whole = throughTrain(find("632"), index)
  assert.equal(whole.destination, "神塚市")
  assert.deepEqual(passengerCouplings(whole, 0).map(item => [item.mode, item.station, item.end, item.units]), [["join", "織本", "久野山", ["01"]]])
  assert.deepEqual(throughUnitsAt(whole, 0), ["71"])
  assert.deepEqual(throughUnitsAt(whole, 3), ["01", "71"])
})

test("続きの情報は、短い保存形式でも残る", () => {
  const packed = packTrain({ ...make(1).find("701") }, "line", [])
  assert.deepEqual((packed.more || packed).through ?? packed.through, { trainNo: "731", direction: "Kudari", merged: false })
})

test("ご案内の順番: 設定がなければ既定の順、足りない項目は決まった場所に足す", async () => {
  const { DEFAULT_GUIDE, guideOf } = await import("../src/utils/boardText.js")
  const keys = settings => guideOf(settings).order.map(item => item.key)
  assert.deepEqual(keys(undefined), DEFAULT_GUIDE.order.map(item => item.key))
  assert.deepEqual(keys({ guide: { order: [{ key: "stops", on: true }, { key: "wait", on: false }] } }),
    ["through", "change", "coupling", "stops", "wait", "connection", "terminal"])
})
