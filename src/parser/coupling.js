// 増結・解結、分割・併合（OuDiaSecond の駅作業）の解析。
//
// 書式（https://oudiasecond.seesaa.net/article/467843165.html ）
//   Operation{駅順}{B前|A後}=…            その駅の作業。カンマ区切りで上から順
//   Operation{駅順}{B|A}.{番号}B=…       {番号}番目の増結の、増結する編成の前作業
//   Operation{駅順}{B|A}.{番号}A=…       {番号}番目の解結の、解結した編成の後作業
//   1/{位置}$時刻        増結。位置 0=後ろ 1=前（運番の並び順での前後。実際の車両の向きではない）
//   2/{位置}${数}/時刻   解結。0=後ろの{数}編成 1=前の{数}編成 2=前の{数}編成を残して後ろを全部
//   Operation{駅順}{B|A}.{番号}A.{番号}A=…  解結した編成をさらに分けた編成の後作業（何段でも重なる）
//   OperationNumber{駅順}=運番;運番  その駅を出るときの編成の並び（あれば、たどった結果より優先する）
//   3/時刻$コード/運番;… 出区・入区。コードが同じ入区と出区は同じ編成　4/… 路線外の始発・終着
//   5/時刻$種類/仮運番   前後の列車への接続。増結の前作業なら併合元の列車から、解結の後作業なら分割先の列車へ
//
// 結果（列車に付ける項目）
//   coupledUnits: [{ unyo, fromIndex, toIndex }]  本体（unyo）以外につながっている運用。null は始発から・終着まで
//   unyoToIndex: 本体の運用が途中で切り離されるときの rawIndex
//   couplings:   [{ kind: "join"|"split", rawIndex, station, trainNo, direction, end, units }] この列車に併合する・分かれる列車
//   through: { trainNo, direction, merged } 乗ったまま先へ行ける続きの列車（番号・種別だけ変わる、または併合先）
//   joinsTrain / splitsTrain: { trainNo, direction, station, destination|origin } 併合先・分割元の列車

const typeOf = event => event.type
const isEnd = event => event.type === 3 || event.type === 4

// "3/600$/01;71" → ["01", "71"]
export function unitNumbers(value) {
  const after = String(value || "").split("$")
  const tail = String(after[after.length - 1] || "").split("/")
  return String(tail[tail.length - 1] || "").split(";").map(item => item.trim()).filter(Boolean)
}
// "5/$3/30" → { mode: 3, units: ["30"] }
function connection(value) {
  const [mode = "", units = ""] = String(value || "").split("$").slice(1).join("$").split("/")
  return { mode: Number(mode) || 0, units: units.split(";").map(item => item.trim()).filter(Boolean) }
}

const bySequence = (a, b) =>
  a.rawIndex - b.rawIndex || (a.side === b.side ? a.tokenIndex - b.tokenIndex : a.side === "B" ? -1 : 1)
const ownEvents = train => (train.couplingEvents || []).filter(event => !event.path).sort(bySequence)
// 増結する編成の前作業・解結した編成の後作業
const childrenOf = (train, parent) => {
  const path = `${parent.path}.${parent.tokenIndex}${parent.type === 1 ? "B" : "A"}`
  return (train.couplingEvents || [])
    .filter(event => event.path === path && event.side === parent.side && event.rawIndex === parent.rawIndex)
    .sort(bySequence)
}
// 入区・出区の連携コード（3/2139$01K、3/2145$01K/）
const linkCode = event => (event?.type === 3 ? String(event.value.split("$")[1] || "").split("/")[0].trim() : "")

const lastOf = list => list[list.length - 1]
const rowsBefore = (train, rawIndex) => {
  const keys = Object.keys(train.unitRows || {}).map(Number).filter(key => key < rawIndex).sort((x, y) => x - y)
  return keys.length ? train.unitRows[lastOf(keys)] : null
}
// 編成の並びが両方のファイルの記載からわかるときだけ、食い違う相手を外す
const conflicts = (part, whole) => Boolean(part && whole && part.some(unyo => !whole.includes(unyo)))

/** 併合・分割の相手の列車を決める。折返しのつながりを決める前に呼ぶ */
export function matchCouplings(trains, { timeToSec, normalizeStation }) {
  const joins = new Map()       // 増結の作業 → { train } か { release }（ほかの列車から解結された編成）
  const mergedInto = new Map()  // 併合元の列車 → { host, event }
  const splitFrom = new Map()   // 分割先の列車 → { host, event }

  const rowOf = (train, rawIndex) => (train.stations || []).find(row => Number(row.rawIndex) === Number(rawIndex)) || null
  const secOf = row => timeToSec(row?.departure || row?.single || row?.arrival)
  const after = (from, to) => { const diff = to - from; return diff < -43200 ? diff + 86400 : diff }
  // 入換があれば入換先の番線
  const trackOf = (children, row, first) => {
    const moves = children.filter(event => typeOf(event) === 0)
    const move = first ? moves[0] : moves[moves.length - 1]
    return move ? String(move.value.match(/^0\/([^$]*)/)?.[1] ?? "") : String(row?.trackIdx ?? "")
  }

  const joinEvents = [], splitEvents = []
  for (const host of trains) {
    for (const event of host.couplingEvents || []) {
      if (event.type !== 1 && event.type !== 2) continue
      const children = childrenOf(host, event)
      const link = children.find(child => child.type === 5)
      // 増結の前作業・解結の後作業が出入区なら、相手の列車はない
      if (!link || children.some(isEnd)) continue
      const row = rowOf(host, event.rawIndex)
      if (!row) continue
      const text = event.type === 1 ? event.value.split("$")[1] : event.value.split("$")[1]?.split("/")[1]
      const own = timeToSec(String(link.value).match(/^5\/(\d{3,6})/)?.[1] || "")
      const at = own >= 0 ? own : timeToSec(text || "") >= 0 ? timeToSec(text) : event.type === 1 ? secOf(row) : timeToSec(row.arrival || row.single || row.departure)
      if (at < 0) continue
      const item = { host, event, row, at, mode: connection(link.value).mode, station: normalizeStation(row.name), track: trackOf(children, row, event.type === 1) }
      if (event.type === 1) joinEvents.push(item)
      else splitEvents.push(item)
    }
  }
  joinEvents.sort((a, b) => a.at - b.at)
  splitEvents.sort((a, b) => a.at - b.at)

  // 併合: この駅で終わる列車のうち、増結の時刻までに着いた近いもの
  for (const item of joinEvents) {
    let best = null, bestScore = Infinity
    for (const train of trains) {
      if (train === item.host || mergedInto.has(train) || !train.stations?.length) continue
      const last = train.stations[train.stations.length - 1]
      if (normalizeStation(last.name) !== item.station) continue
      const ends = ownEvents(train).filter(event => event.side === "A" && event.rawIndex === Number(last.rawIndex))
      if (ends.some(isEnd)) continue
      const link = ends.find(event => event.type === 5)
      const arrive = timeToSec(last.arrival || last.single || last.departure)
      const diff = after(arrive, item.at)
      if (arrive < 0 || diff < -60 || diff > 3600) continue
      if (conflicts(rowsBefore(train, Infinity), item.host.unitRows?.[item.event.rawIndex])) continue
      const sameTrack = trackOf(ends, last, false) === item.track
      // 種類が 2 以上（別列車でない）なら、つながる相手として作られている。そうでない列車は、番線が同じときだけ候補にする
      const marked = link && connection(link.value).mode >= 2
      if (!marked && !sameTrack) continue
      const score = diff + (marked ? 0 : 1200) + (sameTrack ? 0 : 600)
      if (score < bestScore) { best = train; bestScore = score }
    }
    if (!best) continue
    joins.set(item.event, { train: best })
    mergedInto.set(best, { host: item.host, event: item.event })
  }

  // 分割: この駅から始まる列車のうち、解結の時刻よりあとに出る近いもの
  const loose = []
  for (const item of splitEvents) {
    let best = null, bestScore = Infinity
    for (const train of trains) {
      if (train === item.host || splitFrom.has(train) || !train.stations?.length) continue
      const first = train.stations[0]
      if (normalizeStation(first.name) !== item.station) continue
      const starts = ownEvents(train).filter(event => event.side === "B" && event.rawIndex === Number(first.rawIndex))
      if (starts.some(isEnd)) continue
      const depart = secOf(first)
      const diff = after(item.at, depart)
      if (depart < 0 || diff < -60 || diff > 7200) continue
      // 分割先が、始発でほかの編成をつないでから出ることもある（そのときの並びは比べない）
      const joinsHere = starts.some(event => event.type === 1)
      if (!joinsHere && conflicts(train.unitRows?.[Number(first.rawIndex)], rowsBefore(item.host, item.event.rawIndex))) continue
      const sameTrack = trackOf(starts, first, true) === item.track
      // 「前列車接続」の書いていない列車は、番線が同じときだけ候補にする。
      // 分割先（種類が 2 以上＝別列車でない）は同じ向きに走るので、反対向きは書いてあるものだけ
      const marked = starts.some(event => event.type === 5)
      const sameWay = train.direction === item.host.direction
      if (!marked && (!sameTrack || (!sameWay && item.mode >= 2))) continue
      const score = diff + (marked ? 0 : 600) + (sameTrack ? 0 : 1800) + (sameWay ? 0 : 300)
      if (score < bestScore) { best = train; bestScore = score }
    }
    if (best) splitFrom.set(best, { host: item.host, event: item.event })
    else loose.push(item)
  }

  // 切り離した編成が、そのままほかの列車の増結車になる場合
  for (const item of joinEvents) {
    if (joins.has(item.event)) continue
    let best = -1, bestDiff = Infinity
    loose.forEach((release, index) => {
      if (!release || release.host === item.host || release.station !== item.station) return
      const diff = after(release.at, item.at)
      if (diff >= -60 && diff <= 7200 && diff < bestDiff) { best = index; bestDiff = diff }
    })
    if (best < 0) continue
    joins.set(item.event, { release: loose[best] })
    loose[best] = null
  }

  // 連携コードでつながる入区と出区（いったん車庫などに入った編成が、次の列車で出てくる）
  const depotIns = []
  for (const host of trains) for (const event of host.couplingEvents || []) {
    const code = linkCode(event)
    if (!code || event.side !== "A" || event.path.endsWith("B")) continue
    const row = rowOf(host, event.rawIndex)
    const at = timeToSec(event.value.match(/^3\/(\d{3,6})/)?.[1] || row?.arrival || row?.single || "")
    if (!row || at < 0) continue
    const parent = event.path
      ? host.couplingEvents.find(item => item.type === 2 && item.side === "A" && item.rawIndex === event.rawIndex && `${item.path}.${item.tokenIndex}A` === event.path)
      : null
    depotIns.push({ host, parent, code, at, station: normalizeStation(row.name) })
  }
  const depotSource = (host, event) => {
    const code = linkCode(event), row = rowOf(host, event.rawIndex)
    if (!code || !row) return null
    const at = timeToSec(event.value.match(/^3\/(\d{3,6})/)?.[1] || row.departure || row.single || "")
    return depotIns
      .filter(item => item.code === code && item.host !== host && item.station === normalizeStation(row.name))
      .map(item => ({ ...item, diff: after(item.at, at) }))
      .filter(item => item.diff >= -60)
      .sort((x, y) => x.diff - y.diff)[0] || null
  }
  return { joins, mergedInto, splitFrom, depotSource }
}

/** 運用のつながりをたどって、どの編成がどの列車のどこからどこまで走るかを列車に付ける */
export function assignCoupledUnits(trains, match, { nextTrainOf, previousTrainOf, explicit }) {
  const results = new Map() // 列車 → { start, units, end, released: Map(作業 → 運番の一覧), changed }
  const working = new Set()

  const provisional = (host, event) => {
    const child = childrenOf(host, event).find(item => item.type === 5)
    return child ? connection(child.value).units : []
  }
  // 出区の編成: 運番が書いてあればそれ、なければ連携コードで入区した編成
  const depotUnits = (host, event) => {
    const names = unitNumbers(event.value)
    if (names.length) return names
    const source = match.depotSource(host, event)
    if (!source) return []
    const result = compute(source.host)
    return (source.parent ? result?.released.get(source.parent) : result?.end) || []
  }

  const startUnits = train => {
    const first = Number(train.stations?.[0]?.rawIndex)
    const depot = ownEvents(train).find(event => event.side === "B" && isEnd(event) && event.rawIndex === first)
    // 始発の駅で増結する列車の並びは増結したあとのものなので、使うのは増結がないときだけ
    const listed = train.unitRows?.[first]
    if (listed && !ownEvents(train).some(event => event.type === 1 && event.side === "B" && event.rawIndex === first)) return listed
    const numbers = depot ? depotUnits(train, depot) : []
    if (numbers.length) return numbers
    const fromSplit = match.splitFrom.get(train)
    let units = []
    if (fromSplit) units = compute(fromSplit.host)?.released.get(fromSplit.event) || []
    else if (previousTrainOf.has(train)) units = compute(previousTrainOf.get(train))?.end || []
    const own = String(train.unyo || "").trim()
    if (!units.length) return own ? [own] : []
    // 列車に運番が書いてあって、受け継いだ運番と違うときは、書いてあるほうを使う
    if (explicit.has(train) && own && !units.includes(own)) return [own, ...units.slice(1)]
    return units
  }

  function compute(train) {
    if (results.has(train)) return results.get(train)
    if (working.has(train)) return null
    working.add(train)
    const start = startUnits(train)
    const list = start.map(unyo => ({ unyo, from: null, to: null }))
    let current = [...list]
    const released = new Map()
    const cutFrom = (units, event) => {
      const position = event.value.match(/^2\/(\d)/)?.[1] || "0"
      const count = Math.max(1, Number(event.value.match(/\$(\d+)/)?.[1]) || 1)
      // つながっている編成を全部は外せない（運番がそろっていないデータ）
      const take = Math.max(0, Math.min(units.length - 1, position === "2" ? units.length - count : count))
      return !take ? [] : position === "1" ? units.slice(0, take) : units.slice(-take)
    }
    const attach = (units, added, event) => (event.value.startsWith("1/1") ? [...added, ...units] : [...units, ...added])
    // 外した編成・つなぐ編成の中で、さらに分けたりつないだりする
    const rearrange = (names, event) => {
      let rest = names
      for (const child of childrenOf(train, event)) {
        if (child.type === 1) rest = attach(rest, joinedUnits(child), child)
        else if (child.type === 2) {
          const cut = cutFrom(rest, child)
          rest = rest.filter(name => !cut.includes(name))
          released.set(child, rearrange(cut, child))
        }
      }
      return rest
    }
    const joinedUnits = event => {
      const partner = match.joins.get(event)
      const depot = childrenOf(train, event).find(isEnd)
      let names = depot ? depotUnits(train, depot) : []
      if (!names.length && partner?.train) names = compute(partner.train)?.end || []
      if (!names.length && partner?.release) names = compute(partner.release.host)?.released.get(partner.release.event) || []
      if (!names.length) names = provisional(train, event)
      return rearrange(names, event)
    }
    const events = ownEvents(train)
    for (const event of events) {
      if (event.type === 1) {
        let names = joinedUnits(event)
        // ファイルに書いてある並びから、増えた編成がわかるとき
        const listed = train.unitRows?.[event.rawIndex]
        const only = events.filter(item => (item.type === 1 || item.type === 2) && item.rawIndex === event.rawIndex).length === 1
        if (listed && only) {
          const now = current.map(unit => unit.unyo)
          const more = listed.filter(unyo => !now.includes(unyo))
          if (more.length) names = more
        }
        if (!names.length) names = ["増結"]
        const added = names.map(unyo => ({ unyo, from: event.rawIndex, to: null }))
        list.push(...added)
        current = attach(current, added, event)
      } else if (event.type === 2) {
        const cut = cutFrom(current, event)
        cut.forEach(unit => { unit.to = event.rawIndex })
        current = current.filter(unit => !cut.includes(unit))
        released.set(event, rearrange(cut.map(unit => unit.unyo), event))
      }
    }
    working.delete(train)
    const result = { start, units: list, end: current.map(unit => unit.unyo), released }
    results.set(train, result)
    return result
  }

  const changed = new Set()
  for (const train of trains) {
    const { start, units } = compute(train) || { start: [], units: [] }
    if (start.length && !start.includes(String(train.unyo || ""))) {
      train.unyo = start[0]
      changed.add(train)
    }
    const main = String(train.unyo || "")
    const own = units.find(unit => unit.unyo === main && unit.from === null)
    train.coupledUnits = units.filter(unit => unit !== own).map(unit => ({ unyo: unit.unyo, fromIndex: unit.from, toIndex: unit.to }))
    if (own && own.to !== null) train.unyoToIndex = own.to
  }

  // 運番が変わった列車を含むつながりは、順序を数え直す
  for (const train of trains) {
    if (previousTrainOf.has(train)) continue
    const chain = []
    for (let item = train; item && !chain.includes(item); item = nextTrainOf.get(item) || null) chain.push(item)
    if (!chain.some(item => changed.has(item))) continue
    let part = []
    const close = () => part.forEach((item, index) => { item.operationSequence = index + 1; item.operationLength = part.length })
    for (const item of chain) {
      if (part.length && part[0].unyo !== item.unyo) { close(); part = [] }
      part.push(item)
    }
    close()
  }

  // 併合する・分かれる相手を、両方の列車に書いておく
  const nameAt = (train, rawIndex) => (train.stations || []).find(row => Number(row.rawIndex) === Number(rawIndex))?.name || ""
  const link = (kind, partner, { host, event }) => {
    const station = nameAt(host, event.rawIndex)
    const rows = partner.stations || []
    const names = kind === "join" ? results.get(partner)?.end : results.get(host)?.released.get(event)
    ;(host.couplings ||= []).push({
      kind,
      rawIndex: event.rawIndex,
      station,
      trainNo: String(partner.trainNo || ""),
      direction: partner.direction,
      end: (kind === "join" ? rows[0]?.name : partner.destination || rows[rows.length - 1]?.name) || "",
      units: names || [],
    })
    const other = { trainNo: String(host.trainNo || ""), direction: host.direction, station }
    if (kind === "join") partner.joinsTrain = { ...other, destination: host.destination || "" }
    else partner.splitsTrain = { ...other, origin: host.stations?.[0]?.name || "" }
    label(host, event, `${kind === "join" ? "増結" : "解結"} ●レ`, partner.trainNo)
    // 併合元の列車の記事（5/…$2・$3 から付いた「増結 ●レ」）も、相手の番号にする
    if (kind === "join") label(partner, { rawIndex: Number(rows[rows.length - 1]?.rawIndex) }, "増結 ●レ", host.trainNo)
  }
  // 乗ったまま先へ行ける続きの列車（種別変更などで番号だけ変わる・併合する）。種類 0 は別列車＝折返し
  for (const train of trains) {
    const last = Number(lastOf(train.stations || [])?.rawIndex)
    const link = ownEvents(train).find(event => event.side === "A" && event.type === 5 && event.rawIndex === last)
    if (!link || connection(link.value).mode < 1) continue
    const host = match.mergedInto.get(train)?.host
    const next = host || nextTrainOf.get(train)
    if (next?.trainNo && next.direction === train.direction) {
      train.through = { trainNo: String(next.trainNo), direction: next.direction, merged: Boolean(host) }
    }
  }
  // 記事の「●レ」を、わかった列車番号にする
  function label(train, event, text, trainNo) {
    if (!trainNo) return
    const row = (train.stations || []).find(item => Number(item.rawIndex) === Number(event.rawIndex))
    const remark = row?.operationRemarks?.find(item => item?.label === text)
    if (remark) remark.label = text.replace("●", String(trainNo))
  }
  match.mergedInto.forEach((where, train) => link("join", train, where))
  match.splitFrom.forEach((where, train) => link("split", train, where))
  trains.forEach(train => train.couplings?.sort((a, b) => a.rawIndex - b.rawIndex))
}
