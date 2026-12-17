// TrACTIS・チェッカー・書き出しのテスト（node --test tests/ で実行。画面を使わない純粋な関数だけ）
import test from "node:test"
import assert from "node:assert/strict"
import { readOudBuffer } from "../src/tractis/readOudFile.js"
import { proposeStations } from "../src/tractis/trackProposal.js"
import { buildModel, applySeconds, timeProblems } from "../src/tractis/trainModel.js"
import { planDia } from "../src/tractis/plan.js"
import { buildSettings, parseSettingsText, applySettings, applyDiaSettings } from "../src/tractis/settingsFile.js"
import { buildSupplementedParsed, secToRaw } from "../src/tractis/exportToActis.js"
import { checkParsed, rawToSec, trainStops } from "../src/checker/oud2Checker.js"

// ---- テスト用の .oud を作る ----
function oudText({ stations = ["白島", "中町", "北台"], kudari = [], nobori = [], dias = null, fileType = "OuDia.1.02" } = {}) {
  const lines = [`FileType=${fileType}`, "Rosen.", "Rosenmei=テスト線"]
  stations.forEach((name, index) => lines.push("Eki.", `Ekimei=${name}`, "Ekijikokukeisiki=Jikokukeisiki_Hatsuchaku", index === 1 ? "Ekikibo=Ekikibo_Ippan" : "Ekikibo=Ekikibo_Syuyou", "."))
  lines.push("Ressyasyubetsu.", "Syubetsumei=普通", "Ryakusyou=普", ".")
  const diaList = dias || [{ name: "平日", kudari, nobori }]
  for (const dia of diaList) {
    lines.push("Dia.", `DiaName=${dia.name}`, "Kudari.")
    for (const [no, times] of dia.kudari) lines.push("Ressya.", "Houkou=Kudari", "Syubetsu=0", `Ressyabangou=${no}`, `EkiJikoku=${times}`, ".")
    lines.push(".", "Nobori.")
    for (const [no, times] of dia.nobori) lines.push("Ressya.", "Houkou=Nobori", "Syubetsu=0", `Ressyabangou=${no}`, `EkiJikoku=${times}`, ".")
    lines.push(".", ".")
  }
  lines.push(".")
  return lines.join("\r\n") + "\r\n"
}

const BASIC = {
  kudari: [["101", "1;600,1;605/606,1;612/"], ["103", "1;700,1;705/706,1;712/"]],
  nobori: [["102", "1;620,1;626/627,1;633/"], ["104", "1;720,1;726/727,1;733/"]],
}

async function load(text, name = "test.oud") {
  return readOudBuffer(new TextEncoder().encode(text).buffer, name)
}

function plan(file) {
  const model = buildModel(file.parsed)
  const stations = proposeStations(file.parsed).map(p => ({ index: p.index, name: p.name, tracks: p.tracks.map(t => ({ ...t })), status: "proposed" }))
  const work = { seconds: {}, assign: {}, manual: {}, ops: {}, planned: {} }
  for (const diagram of file.summary.diagrams) {
    const result = planDia({ model, dia: diagram.index, stations })
    work.assign[diagram.index] = result.assign
    work.ops[diagram.index] = result.ops
    work.planned[diagram.index] = true
  }
  return { model, stations, work }
}

// ---- 読み込み ----

test("Shift_JIS の .oud を読める", async () => {
  // 「白島」を Shift_JIS で（UTF-8 として読めないバイト列）
  const sjis = new Uint8Array([0x94, 0x92, 0x93, 0x87])
  const head = new TextEncoder().encode("FileType=OuDia.1.02\r\nRosen.\r\nEki.\r\nEkimei=")
  const tail = new TextEncoder().encode("\r\n.\r\n.\r\n")
  const bytes = new Uint8Array([...head, ...sjis, ...tail])
  const file = await readOudBuffer(bytes.buffer, "sjis.oud")
  assert.equal(file.encoding, "Shift_JIS")
  assert.equal(file.parsed.stations[0].name, "白島")
})

test("OuDia でないファイルは分かるエラーにする", async () => {
  await assert.rejects(() => load("これはダイヤではありません"), /FileType/)
})

test("駅が1つ・列車なしでも落ちない", async () => {
  const file = await load(oudText({ stations: ["白島"] }))
  const { model, stations, work } = plan(file)
  assert.equal(model.trains.length, 0)
  assert.equal(stations.length, 1)
  const out = buildSupplementedParsed({ parsed: file.parsed, model, stations, work })
  assert.equal(out.stations.length, 1)
})

test("列車番号のない列車は @始発駅/時刻 の key になる", async () => {
  const file = await load(oudText({ kudari: [["", "1;600,1;605/606,1;612/"]], nobori: [] }))
  const model = buildModel(file.parsed)
  assert.equal(model.trains[0].key, "0:@0/0600")
})

// ---- 3:00 の境目 ----

test("日付をまたぐ列車（23:50 → 0:12）の時刻が前に進む", async () => {
  const file = await load(oudText({ kudari: [["901", "1;2350,1;2355/2356,1;012/"]], nobori: [] }))
  const model = buildModel(file.parsed)
  const train = model.trains[0]
  assert.deepEqual(timeProblems(train), [])
  assert.ok(train.end > train.start, "終着が始発より後")
  assert.equal(train.end - train.start, 22 * 60)
  const stops = trainStops(file.parsed.trains.Kudari[0])
  assert.ok(stops.at(-1).arr > stops[0].dep)
  assert.equal(checkParsed(file.parsed).issues.filter(issue => issue.code === "time-order").length, 0)
})

test("0:30 発の列車は前日の最終列車より後として扱う", async () => {
  const file = await load(oudText({ kudari: [["901", "1;2350,1;2355/2356,1;002/"], ["903", "1;030,1;035/036,1;042/"]], nobori: [] }))
  const model = buildModel(file.parsed)
  const [a, b] = model.trains
  assert.ok(b.start > a.start, "0:30 は 23:50 より後")
})

test("書き出しの時刻は 24 時を回って 0 時に戻る", () => {
  assert.equal(secToRaw(24 * 3600 + 10 * 60), "010")
  assert.equal(secToRaw(5 * 3600 + 47 * 60 + 15), "54715")
  assert.equal(secToRaw(6 * 3600), "600")
  assert.equal(rawToSec("54715"), 5 * 3600 + 47 * 60 + 15)
})

// ---- 設定ファイルの往復 ----

test("設定ファイルを書き出して読み直すと、秒・番線・運用が同じになる", async () => {
  const file = await load(oudText(BASIC))
  const { model, stations, work } = plan(file)
  work.seconds[0] = { "0:101": { 1: [15, -10] } }
  const settings = buildSettings({ fileName: file.fileName, hash: file.hash, stations, model, work, diagrams: file.summary.diagrams })
  const reread = parseSettingsText(JSON.stringify(settings))
  const fresh = proposeStations(file.parsed).map(p => ({ index: p.index, name: p.name, tracks: [], status: "proposed" }))
  const { stations: restored, missing } = applySettings(reread, fresh)
  assert.deepEqual(missing, [])
  assert.deepEqual(restored.map(s => s.tracks.map(t => [t.name, t.dir, t.kind])), stations.map(s => s.tracks.map(t => [t.name, t.dir, t.kind])))
  const { work: back, report } = applyDiaSettings(reread, model, file.summary.diagrams)
  assert.deepEqual(report.missingTrains, [])
  assert.deepEqual(report.changedTimes, [])
  assert.deepEqual(back.seconds[0], work.seconds[0])
  // 番線: 止まる駅だけ比べる
  for (const train of model.trains) {
    for (const point of train.points) {
      if (point.isPass) continue
      assert.equal(back.assign[0]?.[train.key]?.[point.station], work.assign[0][train.key][point.station], `${train.key} 駅${point.station}`)
    }
  }
  const strip = ops => ops.map(op => [op.no, op.items.map(item => (item.t === "r" ? item.key : `x${item.station}/${item.dep}/${item.arr}/${item.from}/${item.to}`))])
  assert.deepEqual(strip(back.ops[0]), strip(work.ops[0]))
})

test(".oud の時刻が変わっていたら、その秒は当てずに報告する", async () => {
  const file = await load(oudText(BASIC))
  const { model, stations, work } = plan(file)
  work.seconds[0] = { "0:101": { 1: [15, 0] } }
  const settings = buildSettings({ fileName: file.fileName, hash: file.hash, stations, model, work, diagrams: file.summary.diagrams })
  const changed = await load(oudText({ ...BASIC, kudari: [["101", "1;600,1;607/608,1;612/"], BASIC.kudari[1]] }))
  const { work: back, report } = applyDiaSettings(settings, buildModel(changed.parsed), changed.summary.diagrams)
  assert.equal(report.changedTimes.length, 1)
  assert.equal(back.seconds[0]["0:101"], undefined)
})

test("列車が消えていたら報告し、運用からも外す", async () => {
  const file = await load(oudText(BASIC))
  const { model, stations, work } = plan(file)
  const settings = buildSettings({ fileName: file.fileName, hash: file.hash, stations, model, work, diagrams: file.summary.diagrams })
  const fewer = await load(oudText({ kudari: [BASIC.kudari[0]], nobori: BASIC.nobori }))
  const { report } = applyDiaSettings(settings, buildModel(fewer.parsed), fewer.summary.diagrams)
  assert.ok(report.missingTrains.some(text => text.includes("103")))
})

test("ダイヤが2つあっても、ダイヤ名で当てはめる（順番が入れ替わっても）", async () => {
  const dias = [{ name: "平日", ...BASIC }, { name: "休日", kudari: [["201", "1;800,1;805/806,1;812/"]], nobori: [] }]
  const file = await load(oudText({ dias }))
  const { model, stations, work } = plan(file)
  const settings = buildSettings({ fileName: file.fileName, hash: file.hash, stations, model, work, diagrams: file.summary.diagrams })
  const swapped = await load(oudText({ dias: [dias[1], dias[0]] }))
  const { report, work: back } = applyDiaSettings(settings, buildModel(swapped.parsed), swapped.summary.diagrams)
  assert.deepEqual(report.missingDias, [])
  assert.deepEqual(report.missingTrains, [])
  assert.ok(back.ops[1]?.length, "平日（2番目になった）にも運用が入る")
})

// ---- ACTIS への書き出し ----

test("書き出し: 秒・番線・運番が列車に入り、元の解析結果は変わらない", async () => {
  const file = await load(oudText(BASIC))
  const { model, stations, work } = plan(file)
  work.seconds[0] = { "0:101": { 1: [15, 30] } }
  const before = JSON.stringify(file.parsed)
  const out = buildSupplementedParsed({ parsed: file.parsed, model, stations, work })
  assert.equal(JSON.stringify(file.parsed), before, "元は書き換えない")
  const t101 = out.trains.Kudari.find(train => train.trainNo === "101")
  const mid = t101.stations.find(row => row.name === "中町")
  assert.equal(rawToSec(mid.arrival), 6 * 3600 + 5 * 60 + 15)
  assert.equal(rawToSec(mid.departure), 6 * 3600 + 6 * 60 + 30)
  assert.ok(t101.stations.every(row => row.isPass || row.track), "止まる駅には番線")
  assert.ok(t101.unyo, "運番が入る")
  const linked = out.trains.Nobori.find(train => train.trainNo === t101.nextTrainNo)
  assert.ok(linked, "次の列車が運用でつながる")
  assert.equal(linked.previousTrainNo, "101")
  assert.equal(checkParsed(out).counts.error, 0)
})

// ---- チェッカー ----

test("チェッカー: 同じ列車番号・時刻の逆転・番号なしを見つける", async () => {
  const file = await load(oudText({
    kudari: [["101", "1;600,1;605/606,1;612/"], ["101", "1;800,1;805/806,1;812/"], ["", "1;900,1;905/906,1;912/"], ["105", "1;1000,1;1005/1003,1;1012/"]],
    nobori: [],
  }))
  const codes = checkParsed(file.parsed).issues.map(issue => issue.code)
  assert.ok(codes.includes("duplicate"))
  assert.ok(codes.includes("no-number"))
  assert.ok(codes.includes("time-order"))
})

test("チェッカー: 問題のないダイヤでは error も warn も出ない", async () => {
  const file = await load(oudText(BASIC))
  const result = checkParsed(file.parsed)
  assert.equal(result.counts.error, 0)
  assert.equal(result.counts.warn, 0)
})
