function normalizeName(value) {
  return String(value ?? "").replace(/\s/g, "").trim()
}

export function stationMatches(station, name) {
  const target = normalizeName(name)
  if (!target) return false

  return [
    station?.name,
    station?.shortName,
    station?.timeName,
    station?.Ekimei,
    station?.EkimeiJikokuRyaku
  ]
    .filter(Boolean)
    .some(value => normalizeName(value) === target)
}

function stationAt(train, name) {
  const stations = Array.isArray(train?.stations) ? train.stations : []
  return stations.find(station => stationMatches(station, name)) || null
}

function parseSeconds(value) {
  if (value === undefined || value === null || value === "") return -1

  const digits = String(value).replace(/[^0-9]/g, "")
  if (!digits) return -1

  if (digits.length <= 4) {
    return Number(digits.slice(0, -2) || 0) * 3600 +
      Number(digits.slice(-2)) * 60
  }

  return Number(digits.slice(0, -4) || 0) * 3600 +
    Number(digits.slice(-4, -2)) * 60 +
    Number(digits.slice(-2))
}

function getTrainNumber(train) {
  return String(
    train?.trainNo ??
    train?.Ressyabangou ??
    train?.ressyabangou ??
    train?.trainNumber ??
    train?.number ??
    ""
  ).trim()
}

function getTrainType(train) {
  return String(
    train?.typeShort ??
    train?.type ??
    "普通"
  ).trim()
}

function getDestination(train) {
  return String(
    train?.destination ??
    train?.finalDest ??
    train?.stations?.at?.(-1)?.name ??
    ""
  ).trim()
}

function getTypeColor(train) {
  const values = [
    train?.trainTypeColor,
    train?.JikokuhyouMojiColor,
    train?.jikokuhyouMojiColor,
    train?.trainType?.JikokuhyouMojiColor,
    train?.trainType?.jikokuhyouMojiColor,
    train?.typeInfo?.JikokuhyouMojiColor,
    train?.typeInfo?.jikokuhyouMojiColor
  ]

  for (const value of values) {
    const text = String(value ?? "").trim()

    if (/^#[0-9a-fA-F]{6}$/.test(text)) return text

    // OUD2: 8桁 BGR (00BBGGRR)
    if (/^[0-9a-fA-F]{8}$/.test(text)) {
      return "#" +
        text.slice(6, 8) +
        text.slice(4, 6) +
        text.slice(2, 4)
    }
  }

  return ""
}

const DAY = 86400
// これより長く停まっている列車は、夜間の留置などで「列車として待っている」のではないとみなす
const LONG_STOP = 2 * 3600

function relationStationTime(station) {
  if (!station) return null

  let arrival = parseSeconds(station.arrival ?? station.arr)
  let departure = parseSeconds(station.departure ?? station.dep ?? station.single)
  if (arrival >= 0 && departure >= 0) {
    // 0時をまたいで停車（23:58 着・0:02 発など）
    if (departure < arrival) departure += DAY
    // 夜をまたいで停まっていた列車は、ここから始発したものとして扱う
    if (departure - arrival > LONG_STOP) arrival = -1
  }

  return {
    arrival,
    departure,
    pass: station.isPass === true || String(station.stopType ?? "") === "2"
  }
}

// 相手の時刻を、自列車の発車に近い方の日にそろえる（終電の 0:02 発を、朝の列車より前と数えないように）
function alignDay(other, base) {
  const time = other.departure >= 0 ? other.departure : other.arrival
  if (time < 0) return other
  const shift = Math.round((base - time) / DAY) * DAY
  if (!shift) return other
  return {
    ...other,
    arrival: other.arrival >= 0 ? other.arrival + shift : -1,
    departure: other.departure >= 0 ? other.departure + shift : -1
  }
}

function isSameDirection(a, b) {
  return !a?.direction || !b?.direction || String(a.direction) === String(b.direction)
}

function isSameDataset(a, b) {
  return !a?.datasetId || !b?.datasetId || String(a.datasetId) === String(b.datasetId)
}

// 途中で番号が変わる列車は、すべての番号
function trainNumbers(train) {
  return train?.parts ? train.parts.map(part => getTrainNumber(part.train)) : [getTrainNumber(train)]
}

// 同じ列車（通した列車どうしは、同じ列車を含んでいれば同じ）
function isSameRun(current, other) {
  if (!current?.parts && !other?.parts) return false
  const own = trainNumbers(current)
  return trainNumbers(other).some(no => no && own.includes(no))
}

// 分割・併合の相手（もとは同じ列車なので、その駅での待避や乗り換えの案内には出さない）
function isCoupledPartner(current, other, stationName) {
  const partners = [
    ...(Array.isArray(current?.couplings) ? current.couplings : Object.values(current?.couplings || {})),
    current?.joinsTrain,
    current?.splitsTrain
  ]
  return partners.some(item =>
    item &&
    trainNumbers(other).includes(String(item.trainNo || "")) &&
    (!item.direction || !other?.direction || item.direction === other.direction) &&
    normalizeName(item.station) === normalizeName(stationName)
  )
}

function makeRelation(kind, stationName, train, station = null) {
  // 途中で種別が変わる列車（throughTrain.js）は、その駅での種別を出す
  const typed = station?.runType || train
  return {
    kind,
    stationName,
    trainId: String(train?.id || ""),
    trainNo: getTrainNumber(train),
    trainType: getTrainType(typed),
    trainTypeColor: getTypeColor(typed),
    destination: getDestination(train)
  }
}

export function getWaitAndConnectionRelations(currentTrain, trains = []) {
  const result = {}
  const currentStations = Array.isArray(currentTrain?.stations) ? currentTrain.stations : []

  const currentTrainId = String(currentTrain?.id || "").trim()
  const currentTrainNo = getTrainNumber(currentTrain)

  for (const station of currentStations) {
    const stationName = String(station?.name || "").trim()
    if (!stationName) continue

    const current = relationStationTime(station)
    if (!current || current.departure < 0) continue
    if (station?.isPass === true || String(station?.stopType ?? "") === "2") continue

    const relations = []

    for (const otherTrain of trains) {
      if (!otherTrain) continue

      const otherTrainId = String(otherTrain?.id || "").trim()
      const otherTrainNo = getTrainNumber(otherTrain)

      if (
        (currentTrainId && otherTrainId && currentTrainId === otherTrainId) ||
        (!currentTrainId && currentTrainNo && currentTrainNo === otherTrainNo)
      ) continue
      if (!isSameDataset(currentTrain, otherTrain)) continue
      if (!isSameDirection(currentTrain, otherTrain)) continue
      if (isSameRun(currentTrain, otherTrain)) continue
      if (isCoupledPartner(currentTrain, otherTrain, stationName)) continue

      const otherStation = stationAt(otherTrain, stationName)
      if (!otherStation) continue

      const otherRaw = relationStationTime(otherStation)
      if (!otherRaw) continue
      const other = alignDay(otherRaw, current.departure)
      const hasArrival = otherRaw.arrival >= 0
      const hasDeparture = otherRaw.departure >= 0

      const otherTime = other.pass
        ? other.departure
        : hasArrival
          ? other.arrival
          : other.departure

      if (other.pass ? !hasDeparture : !hasArrival && !hasDeparture) continue

      // 待避:
      // 自列車が先に駅へ着き、相手列車が先に発車する場合。
      // 相手列車が通過する場合は「通過待ち」になる。
      if (
        current.arrival >= 0 &&
        current.arrival <= otherTime &&
        hasDeparture &&
        other.departure < current.departure
      ) {
        relations.push(
          makeRelation(
            other.pass ? "wait-pass" : "wait",
            stationName,
            otherTrain,
            otherStation
          )
        )
        continue
      }

      // 連絡:
      // 相手列車が駅に到着してから発車する時間帯に、
      // 自列車の発車時刻が含まれる場合。
      if (
        !other.pass &&
        hasArrival &&
        hasDeparture &&
        other.arrival <= current.departure &&
        current.departure <= other.departure
      ) {
        relations.push(
          makeRelation(
            "connection",
            stationName,
            otherTrain,
            otherStation
          )
        )
      }
    }

    if (relations.length > 0) {
      result[stationName] = relations
    }
  }

  return result
}
