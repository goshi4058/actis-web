import "./Staff.css"

import {  useEffect,
  useState
} from "react"

import {
  ref,
  get
} from "firebase/database"

import {
  onAuthStateChanged
} from "firebase/auth"

import {
  useParams,
  useSearchParams
} from "react-router-dom"

import {
  auth,
  database
} from "../firebase/config"

import StaffCard from "../components/staff/StaffCard"
import { useDataset } from "../context/DatasetContext"
import { getWaitAndConnectionRelations } from "../utils/trainRelations"



// OUD2 の Operation に書かれた時刻（548 / 0548 / 54800 など）を 5:48 の形にする
function formatOperationNoteTime(value) {
  const text = String(value || "").trim()
  if (!/^\d{3,6}$/.test(text)) return text
  const hm = text.length <= 4 ? text : text.slice(0, -2)
  const second = text.length <= 4 ? "00" : text.slice(-2)
  const time = `${Number(hm.slice(0, -2) || 0)}:${hm.slice(-2)}`
  return second === "00" ? time : `${time}:${second}`
}

function getCurrentUser() {

  return new Promise(
    resolve => {

      if (
        auth.currentUser
      ) {

        resolve(
          auth.currentUser
        )

        return

      }


      const unsubscribe =
        onAuthStateChanged(
          auth,
          user => {

            unsubscribe()

            resolve(
              user
            )

          }
        )

    }
  )

}


// ========================================
// Operation記事生成
// ========================================

function buildOperationText(
  remark
) {

  if (!remark) {
    return ""
  }


  if (
    typeof remark ===
    "string"
  ) {

    return remark.trim()

  }


  let label =
    String(
      remark.label ||
      ""
    ).trim()


  const time =
    String(
      remark.time ||
      ""
    ).trim()


  const track =
    String(
      remark.trackName ||
      remark.track ||
      remark.trackKey ||
      ""
    ).trim()


  if (
    label ===
    "入区"
  ) {

    label =
      "入庫"

  }


  const parts = []


  if (
    label
  ) {

    parts.push(
      label
    )

  }


  if (
    time
  ) {

    parts.push(
      time
    )

  }


  if (
    track
  ) {

    parts.push(
      track
    )

  }


  return parts.join(
    " "
  )

}


// ========================================
// Operationを始終端へ配置
// ========================================

function applyTerminalOperations(
  train,
  stations
) {

  const result =
    stations.map(
      station => ({

        ...station,

        operationRemarks:
          Array.isArray(
            station.operationRemarks
          )
            ? [
                ...station.operationRemarks
              ]
            : []

      })
    )


  const lines =
    Array.isArray(train?.operationLines)
      ? train.operationLines
      : Array.isArray(train?._operationLines)
        ? train._operationLines
        : []


  lines
    .filter(
      operation =>
        operation?.side ===
        "B"
    )
    .forEach(
      operation => {

        const notes =
          Array.isArray(
            operation.notes
          )
            ? operation.notes
            : []


        notes.forEach(
          note => {

            const text =
              buildOperationText(
                note
              )


            if (
              !text ||
              result.length === 0
            ) {

              return

            }


            const target =
              result[0]


            const duplicate =
              target.operationRemarks
                .some(
                  item =>
                    buildOperationText(
                      item
                    ) ===
                    text
                )


            if (
              !duplicate
            ) {

              target.operationRemarks.push(
                {

                  label:
                    note.label ||
                    "",

                  time:
                    formatOperationNoteTime(
                      note.time
                    ),

                  trackName:
                    note.trackName ||
                    note.track ||
                    note.trackKey ||
                    "",

                  trackKey:
                    note.trackKey ||
                    "",

                  side:
                    "B"

                }
              )

            }

          }
        )

      }
    )


  lines
    .filter(
      operation =>
        operation?.side ===
        "A"
    )
    .forEach(
      operation => {

        const notes =
          Array.isArray(
            operation.notes
          )
            ? operation.notes
            : []


        notes.forEach(
          note => {

            const text =
              buildOperationText(
                note
              )


            if (
              !text ||
              result.length === 0
            ) {

              return

            }


            const target =
              result[
                result.length - 1
              ]


            const duplicate =
              target.operationRemarks
                .some(
                  item =>
                    buildOperationText(
                      item
                    ) ===
                    text
                )


            if (
              !duplicate
            ) {

              target.operationRemarks.push(
                {

                  label:
                    note.label ||
                    "",

                  time:
                    formatOperationNoteTime(
                      note.time
                    ),

                  trackName:
                    note.trackName ||
                    note.track ||
                    note.trackKey ||
                    "",

                  trackKey:
                    note.trackKey ||
                    "",

                  side:
                    "A"

                }
              )

            }

          }
        )

      }
    )


  return result

}


// ========================================
// Staff
// ========================================

function Staff() {

  const {
    selectedDatasetId
  } =
    useDataset()


  const {
    trainId
  } =
    useParams()


  const [
    searchParams
  ] =
    useSearchParams()

  const trainNo =
    searchParams.get("trainNo") ||
    trainId ||
    ""

  const datasetFromUrl =
    searchParams.get("dataset") ||
    ""

  // 行路別スタフから開いた場合のみ、対象の行路を明示する。
  // 列車一覧から開いた場合は rosterId がないため従来どおり表示する。
  const rosterIdFromUrl =
    searchParams.get("rosterId") ||
    ""


  const [
    train,
    setTrain
  ] =
    useState(null)


  const [
    loading,
    setLoading
  ] =
    useState(true)


  const [
    error,
    setError
  ] =
    useState("")

  const [
    rosterInfo,
    setRosterInfo
  ] =
    useState(null)

  // 乗務員行路一覧を再レンダー間で保持する。
  // ここをローカル変数にすると、rosterStationRemarks実行時に消えてしまう。
  const [
    allCrewRosters,
    setAllCrewRosters
  ] =
    useState([])

  const [
    allTrains,
    setAllTrains
  ] =
    useState([])


  useEffect(() => {

    let cancelled =
      false


    const loadTrain =
      async () => {

        try {

          setLoading(
            true
          )

          setError("")


          const user =
            await getCurrentUser()


          if (
            !user
          ) {

            setError(
              "ACTISアカウントにログインしてください。"
            )

            return

          }


          let data = null

          if (trainId) {
            const snapshot =
              await get(
                ref(
                  database,
                  `users/${user.uid}/trains/${trainId}`
                )
              )

            if (snapshot.exists()) {
              data = snapshot.val()
            }
          }

          if (!data && trainNo) {
            const snapshot =
              await get(
                ref(
                  database,
                  `users/${user.uid}/trains`
                )
              )

            if (snapshot.exists()) {
              const allTrains = snapshot.val() || {}
              const wantedDataset =
                datasetFromUrl || selectedDatasetId || ""

              const wantedTrainNo = String(trainNo || "").trim()

              const candidates = Object.entries(allTrains)
                .map(([id, value]) => ({ id, ...(value || {}) }))
                .filter(item => {
                  const itemTrainNo = String(
                    item.trainNo ??
                    item.Ressyabangou ??
                    item.ressyabangou ??
                    item.trainNumber ??
                    item.number ??
                    ""
                  ).trim()

                  const sameTrainNo =
                    itemTrainNo === wantedTrainNo

                  const sameDataset =
                    !wantedDataset ||
                    String(item.datasetId || "").trim() === String(wantedDataset).trim()

                  return sameTrainNo && sameDataset
                })

              data = candidates[0] || null

              if (!data && wantedTrainNo) {
                const fallbackCandidates = Object.entries(allTrains)
                  .map(([id, value]) => ({ id, ...(value || {}) }))
                  .filter(item => {
                    const itemTrainNo = String(
                      item.trainNo ??
                      item.Ressyabangou ??
                      item.ressyabangou ??
                      item.trainNumber ??
                      item.number ??
                      ""
                    ).trim()

                    return itemTrainNo === wantedTrainNo
                  })

                if (fallbackCandidates.length === 1) {
                  data = fallbackCandidates[0]
                }
              }
            }
          }

          if (cancelled) {
            return
          }

          if (!data) {
            setError(
              "指定された列車が見つかりません。"
            )
            return
          }


          const effectiveDatasetId =
            datasetFromUrl || selectedDatasetId

          // 待避・連絡判定用に、同一データセットの全列車を保持する。
          const trainSnapshot =
            await get(
              ref(
                database,
                "users/" + user.uid + "/trains"
              )
            )

          const loadedTrains = trainSnapshot.exists()
            ? Object.entries(trainSnapshot.val() || {})
                .map(([id, value]) => ({ id, ...(value || {}) }))
                .filter(item =>
                  !effectiveDatasetId ||
                  String(item.datasetId || "") === String(effectiveDatasetId)
                )
            : []

          setAllTrains(loadedTrains)

          // 現在の列車が含まれる乗務員行路を取得
          let matchedRoster = null
          let loadedCrewRosters = []

          if (effectiveDatasetId) {
            const rosterSnapshot = await get(
              ref(
                database,
                `users/${user.uid}/datasets/${effectiveDatasetId}/crewRosters`
              )
            )

            if (rosterSnapshot.exists()) {
              const rosterValue = rosterSnapshot.val() || {}

              loadedCrewRosters = Object.entries(rosterValue).map(([rosterId, roster]) => ({
                id: rosterId,
                ...(roster || {}),
                items: Array.isArray(roster?.items) ? roster.items : []
              }))

              // 行路別スタフから開いた場合は、URLで指定された行路を優先する。
              // 列車一覧から開いた場合は rosterId がないため、従来どおり
              // 現在の列車を含む最初の行路を参照する。
              const rosterEntries = Object.entries(rosterValue)
              const orderedRosterEntries = rosterIdFromUrl
                ? rosterEntries.filter(([rosterId]) => String(rosterId) === String(rosterIdFromUrl))
                : rosterEntries

              for (const [rosterId, roster] of orderedRosterEntries) {
                const items = Array.isArray(roster?.items) ? roster.items : []
                const itemIndex = items.findIndex(item =>
                  item?.type === "train" &&
                  String(item?.trainId || "") === String(trainId || data.id || "")
                )

                const fallbackIndex = itemIndex >= 0
                  ? itemIndex
                  : items.findIndex(item =>
                      item?.type === "train" &&
                      String(item?.trainNo || "").trim() === String(data.trainNo || "").trim()
                    )

                if (fallbackIndex >= 0) {
                  matchedRoster = {
                    id: rosterId,
                    ...(roster || {}),
                    itemIndex: fallbackIndex,
                    items
                  }
                  break
                }
              }
            }
          }

          if (cancelled) {
            return
          }

          setAllCrewRosters(loadedCrewRosters)
          setRosterInfo(matchedRoster)

          if (
            effectiveDatasetId &&
            String(
              data.datasetId || ""
            ) !==
            String(
              effectiveDatasetId
            )
          ) {

            setError(
              "選択中のデータセットに属する列車ではありません。"
            )

            return

          }


          const rawStations =
            Array.isArray(
              data.stations
            )
              ? data.stations
              : []


          let stations =
            rawStations.map(
              station => ({

                ...station,

                name:
                  station?.name ||
                  "",

                track:
                  station?.track ||
                  station?.trackName ||
                  "",

                arrival:
                  station?.arrival ||
                  station?.arr ||
                  "",

                departure:
                  station?.departure ||
                  station?.dep ||
                  "",

                remarks:
                  station?.remarks ||
                  "",

                isPass:
                  station?.isPass === true,

                stopType:
                  String(
                    station?.stopType ??
                    "1"
                  ),

                operationRemarks:
                  Array.isArray(
                    station?.operationRemarks
                  )
                    ? [
                        ...station.operationRemarks
                      ]
                    : []

              })
            )


          stations =
            applyTerminalOperations(
              data,
              stations
            )

          // 増結元列車の運転区間は、接続先列車の運番や列車番号を引き継がず、
          // 増結駅より先の駅だけをスタフ表示に追加する。
          const continuationTrainNo = String(data.coupledContinuationTrainNo || "").trim()
          const continuationTrain = continuationTrainNo
            ? loadedTrains.find(item =>
                String(item.trainNo || item.Ressyabangou || "").trim() === continuationTrainNo &&
                (!effectiveDatasetId || String(item.datasetId || "") === String(effectiveDatasetId))
              )
            : null

          if (continuationTrain && Array.isArray(continuationTrain.stations)) {
            const normalizeStationName = value => String(value || "").replace(/\s+/g, "").trim()
            const joinStationName = normalizeStationName(
              stations[stations.length - 1]?.name || stations[stations.length - 1]?.shortName
            )
            const continuationStations = continuationTrain.stations
            const joinIndex = continuationStations.findIndex(station =>
              normalizeStationName(station?.name || station?.shortName) === joinStationName
            )

            if (joinStationName && joinIndex >= 0) {
              const appendedStations = continuationStations.slice(joinIndex + 1).map(station => ({
                ...station,
                name: station?.name || "",
                track: station?.track || station?.trackName || "",
                arrival: station?.arrival || station?.arr || "",
                departure: station?.departure || station?.dep || "",
                remarks: station?.remarks || "",
                isPass: station?.isPass === true,
                stopType: String(station?.stopType ?? "1"),
                operationRemarks: Array.isArray(station?.operationRemarks) ? [...station.operationRemarks] : []
              }))
              stations = [...stations, ...appendedStations]
            }
          }

          let operatingStations =
            stations.filter(
              station =>
                station.stopType !==
                  "0" &&
                station.stopType !==
                  "3"
            )

          // 行路別スタフでは、乗務員交代駅を境界として
          // 「自分の行路が担当する区間」だけを表示する。
          // rosterId がない場合（列車一覧から開いた場合）は従来どおり全区間を表示。
          if (rosterIdFromUrl && matchedRoster) {
            const rosterItem = matchedRoster.items?.[matchedRoster.itemIndex] || null
            const startDutyStation = String(rosterItem?.startDutyStation || "").trim()
            const endDutyStation = String(rosterItem?.endDutyStation || "").trim()

            const stationMatches = (station, target) => {
              if (!target) return false
              const values = [
                station?.name,
                station?.shortName,
                station?.timeName,
                station?.Ekimei,
                station?.EkimeiJikokuRyaku
              ]
                .map(value => String(value ?? "").trim())
                .filter(Boolean)
              return values.includes(target)
            }

            let segmentStart = 0
            let segmentEnd = operatingStations.length - 1

            if (startDutyStation) {
              const index = operatingStations.findIndex(station =>
                stationMatches(station, startDutyStation)
              )
              if (index >= 0) segmentStart = index
            }

            if (endDutyStation) {
              const index = operatingStations.findIndex(station =>
                stationMatches(station, endDutyStation)
              )
              if (index >= 0) segmentEnd = index
            }

            if (segmentStart <= segmentEnd) {
              operatingStations = operatingStations.slice(segmentStart, segmentEnd + 1)
            }
          }


          let start =
            -1


          let end =
            -1


          operatingStations.forEach(
            (
              station,
              index
            ) => {

              const hasTime =
                Boolean(
                  station.arrival ||
                  station.departure ||
                  station.single ||
                  station.isPass ||
                  station.operationRemarks?.length
                )


              if (
                hasTime
              ) {

                if (
                  start === -1
                ) {

                  start =
                    index

                }


                end =
                  index

              }

            }
          )


          let displayStations =
            operatingStations


          if (
            start !== -1 &&
            end !== -1
          ) {

            displayStations =
              operatingStations.slice(
                start,
                end + 1
              )

          }


          if (
            displayStations.length >
            0
          ) {

            displayStations[0] = {

              ...displayStations[0],

              arrival:
                ""

            }

          }


          if (
            displayStations.length >
            0
          ) {

            const lastIndex =
              displayStations.length - 1


            displayStations[
              lastIndex
            ] = {

              ...displayStations[
                lastIndex
              ],

              departure:
                ""

            }

          }


          const finalDest =
            displayStations.length >
            0

              ? displayStations[
                  displayStations.length - 1
                ]?.name || ""

              : ""


          if (
            cancelled
          ) {

            return

          }


          setTrain({

            ...data,

            stations:
              displayStations,

            finalDest,

            destination:
              data.coupledContinuationTrainNo
                ? finalDest
                : data.destination || finalDest

          })

        }

        catch (
          err
        ) {

          console.error(
            "Staff load error:",
            err
          )


          if (
            !cancelled
          ) {

            setError(
              `列車データを取得できませんでした：${err.message}`
            )

          }

        }

        finally {

          if (
            !cancelled
          ) {

            setLoading(
              false
            )

          }

        }

      }


    loadTrain()


    return () => {

      cancelled =
        true

    }

  }, [trainId, trainNo, datasetFromUrl, rosterIdFromUrl, selectedDatasetId])


  if (
    loading
  ) {

    return (

      <div>

        <h1>
          スタフ表示
        </h1>

        <p>
          読み込み中...
        </p>

      </div>

    )

  }


  if (
    error
  ) {

    return (

      <div>

        <h1>
          スタフ表示
        </h1>

        <p>
          {error}
        </p>

      </div>

    )

  }


  if (
    !train
  ) {

    return null

  }


  const currentRosterItem = rosterInfo?.items?.[rosterInfo.itemIndex] || null

  const nextRosterTrainItem = (() => {
    if (!rosterInfo?.items || rosterInfo.itemIndex === undefined) return null
    for (let i = Number(rosterInfo.itemIndex) + 1; i < rosterInfo.items.length; i += 1) {
      const item = rosterInfo.items[i]
      if (item?.type === "train") return item
    }
    return null
  })()

  const previousRosterTrainItem = (() => {
    if (!rosterInfo?.items || rosterInfo.itemIndex === undefined) return null
    for (let i = Number(rosterInfo.itemIndex) - 1; i >= 0; i -= 1) {
      const item = rosterInfo.items[i]
      if (item?.type === "train") return item
    }
    return null
  })()

  const waitConnectionRemarks = getWaitAndConnectionRelations(
    train,
    allTrains
  )

  const rosterStationRemarks = (() => {
    const result = {}
    const currentRosterId = String(rosterInfo?.id || "")
    const currentTrainId = String(train?.id || trainId || "")
    const currentTrainNo = String(train?.trainNo || "").trim()

    const findOtherRosterNames = (stationName, mode) => {
      const station = String(stationName || "").trim()
      if (!station) return []

      const names = []

      for (const roster of allCrewRosters) {
        if (String(roster?.id || "") === currentRosterId) continue

        const items = Array.isArray(roster?.items) ? roster.items : []
        const hasMatchingExchange = items.some(item => {
          if (item?.type !== "train") return false

          const sameTrain =
            (currentTrainId && String(item?.trainId || "") === currentTrainId) ||
            (!item?.trainId && currentTrainNo && String(item?.trainNo || "").trim() === currentTrainNo)

          if (!sameTrain) return false

          if (mode === "before") {
            return String(item?.endDutyStation || "").trim() === station
          }

          return String(item?.startDutyStation || "").trim() === station
        })

        if (hasMatchingExchange) {
          const name = String(roster?.name || "").trim()
          if (name && !names.includes(name)) names.push(name)
        }
      }

      return names
    }

    const before = String(currentRosterItem?.startDutyStation || "").trim()
    const after = String(currentRosterItem?.endDutyStation || "").trim()

    if (before) {
      const names = findOtherRosterNames(before, "before")
      result[before] = names.length
        ? `乗務員交代（${names.join(" / ")}へ）`
        : "乗務員交代"
    }

    if (after) {
      const names = findOtherRosterNames(after, "after")
      const text = names.length
        ? `乗務員交代（${names.join(" / ")}へ）`
        : "乗務員交代"
      result[after] = result[after]
        ? `${result[after]} / ${text}`
        : text
    }

    return result
  })()

  return (

    <div>


      <h1>
        スタフ表示
      </h1>


      {rosterInfo && (
        <section className="staff-roster-info">
          <div className="staff-roster-info-head">
            <div>
              <span className="staff-roster-info-label">行路情報</span>
              <h2>{rosterInfo.name || "名称未設定"}</h2>
            </div>
            <span className="staff-roster-info-type">
              {rosterInfo.crewType || "乗務員"}
            </span>
          </div>

          <div className="staff-roster-info-grid">
            <div>
              <span>行路内順序</span>
              <strong>
                {rosterInfo.itemIndex + 1} / {rosterInfo.items.length}
              </strong>
            </div>
            <div>
              <span>列車数</span>
              <strong>
                {rosterInfo.items.filter(item => item?.type === "train").length}列車
              </strong>
            </div>
            <div>
              <span>行路ID</span>
              <strong>{rosterInfo.id}</strong>
            </div>
          </div>

          <div className="staff-roster-info-sequence">
            {rosterInfo.items.map((item, index) => {
              if (item?.type !== "train") {
                const labels = {
                  change: "乗務員交代",
                  break: "休憩",
                  wait: "待機",
                  report: "出勤",
                  finish: "退勤"
                }
                return (
                  <span
                    key={`roster-event-${index}`}
                    className="staff-roster-sequence-event"
                  >
                    {labels[item?.type] || "イベント"}
                  </span>
                )
              }

              const active = String(item.trainId || "") === String(train.id || trainId || "")
                || String(item.trainNo || "") === String(train.trainNo || "")

              return (
                <span
                  key={`roster-train-${index}`}
                  className={`staff-roster-sequence-train ${active ? "active" : ""}`}
                >
                  {item.trainNo || "—"}
                </span>
              )
            })}
          </div>
        </section>
      )}

      <div
        className="trains-container"
      >

        <StaffCard
          train={train}
          rosterItem={currentRosterItem}
          stationRemarks={rosterStationRemarks}
          relationRemarks={waitConnectionRemarks}
          nextTrainNoOverride={nextRosterTrainItem?.trainNo || ""}
          nextTrainIdOverride={nextRosterTrainItem?.trainId || ""}
          previousTrainNoOverride={previousRosterTrainItem?.trainNo || ""}
          previousTrainIdOverride={previousRosterTrainItem?.trainId || ""}
        />

      </div>

    </div>

  )

}


export default Staff
