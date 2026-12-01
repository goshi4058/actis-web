// 列車ごとの乗務員交代（どの駅で、どの行路からどの行路へ）
//   行路の列車項目の endDutyStation（ここまで乗る）と startDutyStation（ここから乗る）を結ぶ。
//   古いデータの afterChangeStation / beforeChangeStation も読む。
// 戻り値: { [駅名]: "交代　1行路→3行路" }

function endStationOf(item) {
  return String(item?.endDutyStation || item?.afterChangeStation || "").trim()
}

function startStationOf(item) {
  return String(item?.startDutyStation || item?.beforeChangeStation || "").trim()
}

function isSameTrain(item, train) {
  if (item?.type !== "train") return false
  const trainId = String(train?.id || "")
  if (trainId && item?.trainId) return String(item.trainId) === trainId
  const trainNo = String(train?.trainNo || "").trim()
  return Boolean(trainNo) && String(item?.trainNo || "").trim() === trainNo
}

export function crewChangesForTrain(train, rosters = []) {
  const list = Array.isArray(rosters) ? rosters : []
  const ends = new Map()   // 駅 → この駅で降りる行路名
  const starts = new Map() // 駅 → この駅から乗る行路名

  const push = (map, station, name) => {
    if (!station) return
    const names = map.get(station) || []
    if (!names.includes(name)) names.push(name)
    map.set(station, names)
  }

  for (const roster of list) {
    const items = Array.isArray(roster?.items) ? roster.items : []
    const name = String(roster?.name || "").trim() || "行路"
    for (const item of items) {
      if (!isSameTrain(item, train)) continue
      push(ends, endStationOf(item), name)
      push(starts, startStationOf(item), name)
    }
  }

  const result = {}
  const stations = new Set([...ends.keys(), ...starts.keys()])
  for (const station of stations) {
    const from = (ends.get(station) || []).join("・")
    const to = (starts.get(station) || []).join("・")
    result[station] = `交代　${from || "—"}→${to || "—"}`
  }
  return result
}
