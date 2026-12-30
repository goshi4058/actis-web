import "./Staff.css"

import {
  Fragment,
  useEffect,
  useMemo,
  useState
} from "react"

import {
  Link,
  useSearchParams
} from "react-router-dom"

import {
  useDataset
} from "../context/DatasetContext"

import { useDataSource } from "../data/dataSource"
import Icon from "../components/shell/Icon.jsx"
import PageHead from "../components/shell/PageHead.jsx"
import { datasetSiblings } from "../components/shell/navConfig"
import { useFleet } from "../fleet/useFleet"
import { assignmentIssues, autoAssign, displayCars, formationList, opKey } from "../fleet/fleetModel"
import { couplingsOf } from "../fleet/trainCars"
import "./Fleet.css"


function getDirectionLabel(
  direction
) {

  if (
    direction === "Kudari"
  ) {

    return "下り"

  }


  if (
    direction === "Nobori"
  ) {

    return "上り"

  }


  return "—"

}


function getFirstStation(
  train
) {

  if (
    !Array.isArray(
      train?.stations
    )
  ) {

    return null

  }


  return (
    train.stations[0] ||
    null
  )

}


function getLastStation(
  train
) {

  if (
    !Array.isArray(
      train?.stations
    )
  ) {

    return null

  }


  return (
    train.stations[
      train.stations.length - 1
    ] ||
    null
  )

}


function getTimeValue(
  station
) {

  if (!station) {
    return ""
  }


  return (
    station.departure ||
    station.dep ||
    station.arrival ||
    station.arr ||
    station.single ||
    ""
  )

}


function formatTime(
  value
) {

  if (!value) {
    return "—"
  }


  const text =
    String(value).trim()


  if (!text) {
    return "—"
  }


  if (
    text.length <= 4
  ) {

    const hour =
      text.slice(
        0,
        -2
      ) || "0"

    const minute =
      text.slice(-2)


    return `${hour}:${minute}`

  }


  const hour =
    text.slice(
      0,
      -4
    ) || "0"


  const minute =
    text.slice(
      -4,
      -2
    )


  return `${hour}:${minute}`

}


function getStartTime(
  train
) {

  return formatTime(
    getTimeValue(
      getFirstStation(
        train
      )
    )
  )

}


function getEndTime(
  train
) {

  return formatTime(
    getTimeValue(
      getLastStation(
        train
      )
    )
  )

}


function getOrigin(
  train
) {

  return (
    train.origin ||
    getFirstStation(
      train
    )?.name ||
    "—"
  )

}


function getDestination(
  train
) {

  return (
    train.destination ||
    train.finalDest ||
    getLastStation(
      train
    )?.name ||
    "—"
  )

}


function getOperationLabel(
  train
) {

  if (!train) {
    return "運用未設定"
  }


  const directValues = [

    train.unyo,

    train.operation,

    train.operationNo,

    train.operationNumber,

    train.unyoNo

  ]


  for (
    const value of directValues
  ) {

    if (
      value === undefined ||
      value === null
    ) {

      continue

    }


    const text =
      String(value).trim()


    if (
      text &&
      text !== "null" &&
      text !== "undefined"
    ) {

      return text

    }

  }


  /*
   * operationLines
   */

  if (
    Array.isArray(
      train.operationLines
    )
  ) {

    for (
      const line of train.operationLines
    ) {

      if (!line) {
        continue
      }


      const lineValues = [

        line.unyo,

        line.operation,

        line.operationNo,

        line.operationNumber,

        line.value

      ]


      for (
        const value of lineValues
      ) {

        if (
          value === undefined ||
          value === null
        ) {

          continue

        }


        const text =
          String(value).trim()


        if (!text) {
          continue
        }


        /*
         * valueがそのまま運用番号の場合
         */

        if (
          !text.includes("/") &&
          !text.includes("$")
        ) {

          return text

        }


        /*
         * $/101
         * $/A01
         * など
         */

        const match =
          text.match(
            /\$\/([^,\s]+)/
          )


        if (
          match &&
          match[1]
        ) {

          const operationName =
            match[1].trim()


          if (
            operationName
          ) {

            return operationName

          }

        }


        /*
         * notes側にも運用番号が
         * 入っている場合
         */

        if (
          Array.isArray(
            line.notes
          )
        ) {

          for (
            const note of line.notes
          ) {

            if (!note) {
              continue
            }

            const noteValues = [

              note.unyo,

              note.operation,

              note.operationNo,

              note.operationNumber

            ]


            for (
              const noteValue
              of noteValues
            ) {

              if (
                noteValue === undefined ||
                noteValue === null
              ) {

                continue

              }


              const noteText =
                String(
                  noteValue
                ).trim()


              if (
                noteText
              ) {

                return noteText

              }

            }

          }

        }

      }

    }

  }


  /*
   * operationsオブジェクト
   */

  if (
    train.operations &&
    typeof train.operations ===
      "object"
  ) {

    const operationValues =
      Object.values(
        train.operations
      )


    for (
      const value of operationValues
    ) {

      if (
        value === undefined ||
        value === null
      ) {

        continue

      }


      const text =
        String(value).trim()


      if (!text) {
        continue
      }


      const match =
        text.match(
          /\$\/([^,\s]+)/
        )


      if (
        match &&
        match[1]
      ) {

        const operationName =
          match[1].trim()


        if (
          operationName
        ) {

          return operationName

        }

      }

    }

  }


  /*
   * operationRemarksに運用番号が
   * 保存されている場合
   */

  if (
    Array.isArray(
      train.operationRemarks
    )
  ) {

    for (
      const remark of train.operationRemarks
    ) {

      if (!remark) {
        continue
      }


      if (
        typeof remark === "string"
      ) {

        const match =
          remark.match(
            /\$\/([^,\s]+)/
          )


        if (
          match &&
          match[1]
        ) {

          return match[1].trim()

        }


        continue

      }


      const values = [

        remark.unyo,

        remark.operation,

        remark.operationNo,

        remark.operationNumber

      ]


      for (
        const value of values
      ) {

        if (
          value === undefined ||
          value === null
        ) {

          continue

        }


        const text =
          String(value).trim()


        if (
          text
        ) {

          return text

        }

      }

    }

  }


  return "運用未設定"

}

function sortOperationTrains(
  a,
  b
) {

  const sequenceA =
    Number(
      a.operationSequence
    )


  const sequenceB =
    Number(
      b.operationSequence
    )


  const validA =
    Number.isFinite(
      sequenceA
    )


  const validB =
    Number.isFinite(
      sequenceB
    )


  if (
    validA &&
    validB
  ) {

    return (
      sequenceA -
      sequenceB
    )

  }


  if (validA) {
    return -1
  }


  if (validB) {
    return 1
  }


  return String(
    a.trainNo || ""
  ).localeCompare(
    String(
      b.trainNo || ""
    ),
    undefined,
    {
      numeric: true
    }
  )

}


// 列車のうち、増結車が併結している区間（fromIndex〜toIndex）だけを持つ写し
function coupledPart(train, unit) {
  const stations = Array.isArray(train?.stations) ? train.stations : []
  const indexOf = rawIndex => stations.findIndex(station => Number(station?.rawIndex) === Number(rawIndex))
  const from = unit.fromIndex === null || unit.fromIndex === undefined ? 0 : Math.max(0, indexOf(unit.fromIndex))
  const toFound = unit.toIndex === null || unit.toIndex === undefined ? -1 : indexOf(unit.toIndex)
  const to = toFound < 0 ? stations.length - 1 : toFound
  const part = stations.slice(from, to + 1).map((station, index, list) => ({
    ...station,
    // 区間の端は、併結を始めた駅の発・切り離した駅の着として扱う
    arrival: index === 0 ? "" : station.arrival,
    departure: index === list.length - 1 ? "" : station.departure
  }))
  return {
    ...train,
    stations: part.length ? part : stations,
    origin: undefined,
    destination: part.at(-1)?.name || train.destination,
    coupledPartOf: String(train.unyo || ""),
    coupledFrom: from > 0 ? stations[from]?.name || "" : "",
    coupledTo: toFound >= 0 && toFound < stations.length - 1 ? stations[toFound]?.name || "" : ""
  }
}

// 運用の列車を時刻順に並べる（増結車の運用は、ほかの運用の列車の一部なので時刻で並べる）
function sortByStart(a, b) {
  const sa = getTrainSpan(a)?.start ?? 0
  const sb = getTrainSpan(b)?.start ?? 0
  return sa - sb
}

const DAY_START = 4 * 60
const DAY_END = 26 * 60

function timeToMinutes(value) {
  const text = String(value ?? "").trim()
  if (!text) {
    return null
  }
  if (text.includes(":")) {
    const [h, m] = text.split(":").map(Number)
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null
  }
  if (!/^\d{3,6}$/.test(text)) {
    return null
  }
  const hm = text.length <= 4 ? text : text.slice(0, -2)
  const hour = Number(hm.slice(0, -2) || 0)
  const minute = Number(hm.slice(-2))
  return hour * 60 + minute
}

function timedStations(train) {
  return (Array.isArray(train?.stations) ? train.stations : []).filter(station => getTimeValue(station))
}

function getTrainSpan(train) {
  const stations = timedStations(train)
  let start = timeToMinutes(getTimeValue(stations[0]))
  let end = timeToMinutes(getTimeValue(stations[stations.length - 1]))
  if (start === null) {
    return null
  }
  if (start < 3 * 60) {
    start += 24 * 60
  }
  if (end === null) {
    end = start
  }
  while (end < start) {
    end += 24 * 60
  }
  return { start, end }
}

function validColor(value) {
  const text = String(value || "").trim()
  return /^#[0-9a-fA-F]{6}$/.test(text) ? text : ""
}

function TypeBadge({ train }) {
  const color = validColor(train.trainTypeColor)
  return (
    <span className="ax-type" style={color ? { background: color } : undefined}>
      {train.typeShort || train.type || "—"}
    </span>
  )
}

function OperationChain({ trains }) {
  const source = useDataSource()
  return (
    <div className="ax-chain">
      <div className="ax-chain-track">
        {trains.map((train, index) => {
          const previous = trains[index - 1]
          const prevSpan = previous ? getTrainSpan(previous) : null
          const span = getTrainSpan(train)
          const gap = prevSpan && span ? span.start - prevSpan.end : null

          return (
            <Fragment key={train.id}>
              {index > 0 && (
                <div className="ax-link">
                  {gap !== null && gap >= 0 ? `${gap}分` : "—"}
                  <span>{
                    previous?.joinsTrain && previous.joinsTrain.trainNo === train.trainNo ? "併合"
                      : train.splitsTrain && train.splitsTrain.trainNo === previous?.trainNo ? "分割"
                        : previous && getDestination(previous) === getOrigin(train) ? "折返" : "接続"
                  }</span>
                </div>
              )}
              <Link className="ax-leg" to={source.to(`/staff/${train.id}`)}>
                <div className="ax-leg-1">
                  <b>{train.trainNo || "—"}</b>
                  <TypeBadge train={train} />
                  <span className="ax-pill" style={{ height: 18, fontSize: 10.5 }}>
                    {getDirectionLabel(train.direction)}
                  </span>
                </div>
                <div className="ax-leg-2">{getOrigin(train)} → {getDestination(train)}</div>
                {couplingsOf(train).map((item, index) => (
                  <div className="ax-leg-3" key={index}>{item.station}で{item.trainNo}{item.kind === "split" ? `（${item.end}行き）を分割` : `（${item.end}から）と併合`}</div>
                ))}
                {train.splitsTrain && <div className="ax-leg-3">{train.splitsTrain.station}で{train.splitsTrain.trainNo}から分割</div>}
                {train.joinsTrain && <div className="ax-leg-3">{train.joinsTrain.station}で{train.joinsTrain.trainNo}に併合</div>}
                {train.coupledPartOf !== undefined && (
                  <div className="ax-leg-3">
                    {train.coupledPartOf ? `${train.coupledPartOf}運用に併結` : "併結"}
                    {train.coupledFrom && `（${train.coupledFrom}で増結）`}
                    {train.coupledTo && `（${train.coupledTo}で解結）`}
                  </div>
                )}
                <div className="ax-leg-3">{getStartTime(train)} – {getEndTime(train)}</div>
                <div className="ax-leg-4">スタフを開く →</div>
              </Link>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

// 運用一覧の「編成」「両数」の列（ログイン中の自分のダイヤだけ）
function FleetCells({ operation, fleet }) {
  const key = opKey(operation)
  const assignedId = fleet.assign?.[key] || ""
  const formation = fleet.formations.find(item => item.id === assignedId) || null
  const opCars = fleet.opCars?.[key] ?? ""
  const shown = displayCars(formation, opCars)
  const stop = event => event.stopPropagation()
  if (operation === "運用未設定") return <><td /><td /></>
  return (
    <>
      <td onClick={stop}>
        <select
          className="op-fleet-select"
          value={formation ? assignedId : ""}
          onChange={event => fleet.onAssign(key, event.target.value || null)}
          aria-label={`運用 ${operation} の編成`}
          style={formation ? { borderColor: formation.color } : undefined}
        >
          <option value="">編成なし</option>
          {fleet.formations.map(item => {
            const other = fleet.usedBy.get(item.id)
            return (
              <option key={item.id} value={item.id}>
                {item.label}（{item.cars}両）{other && other !== operation ? ` ← ${other}` : other ? "" : " 予備"}
              </option>
            )
          })}
        </select>
      </td>
      <td onClick={stop} className="ax-num">
        <input
          className="op-cars-input"
          type="number"
          min="1"
          max="20"
          value={opCars}
          placeholder="—"
          onChange={event => fleet.onCars(key, event.target.value === "" ? null : Math.max(1, Number(event.target.value) || 1))}
          aria-label={`運用 ${operation} の両数`}
          title="運用の両数（任意）"
        />
        <span className={`op-cars-tag ${shown.from}`} title={`表示する両数: ${shown.from}から`}>{shown.cars ? `${shown.cars}両` : "未定"}</span>
      </td>
    </>
  )
}

function OperationRow({ operation, trains, open, onToggle, fleet = null }) {
  const hasCoupled = trains.some(train => train.coupledPartOf !== undefined)
  const allCoupled = trains.length > 0 && trains.every(train => train.coupledPartOf !== undefined)
  const sortedTrains = useMemo(() => [...trains].sort(hasCoupled ? sortByStart : sortOperationTrains), [trains, hasCoupled])
  const firstTrain = sortedTrains[0]
  const lastTrain = sortedTrains[sortedTrains.length - 1]
  const range = DAY_END - DAY_START

  return (
    <>
      <tr className={`row ${open ? "open" : ""}`} onClick={onToggle}>
        <td><Icon name="chevRight" size={16} className="ax-chev" /></td>
        <td>
          <b className="ax-num">{operation}</b>
          {allCoupled && <span className="ax-pill" style={{ height: 18, fontSize: 10.5, marginLeft: 6 }}>増結車</span>}
        </td>
        <td className="ax-num">{sortedTrains.length}本</td>
        {fleet && <FleetCells operation={operation} fleet={fleet} />}
        <td>
          <span className="ax-num">{firstTrain ? getStartTime(firstTrain) : "—"}</span>{" "}
          <span className="sub">{firstTrain ? getOrigin(firstTrain) : ""}</span>
        </td>
        <td className="hide-sm">
          <span className="ax-num">{lastTrain ? getEndTime(lastTrain) : "—"}</span>{" "}
          <span className="sub">{lastTrain ? getDestination(lastTrain) : ""}</span>
        </td>
        <td className="hide-sm">
          <div className="ax-bar">
            {sortedTrains.map(train => {
              const span = getTrainSpan(train)
              if (!span) {
                return null
              }
              const left = Math.max(0, (span.start - DAY_START) / range * 100)
              const width = Math.max(0.6, (span.end - span.start) / range * 100)
              return (
                <span
                  key={train.id}
                  title={`${train.trainNo || ""} ${getStartTime(train)}–${getEndTime(train)}`}
                  style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%`, background: validColor(train.trainTypeColor) || "#4b5563" }}
                />
              )
            })}
          </div>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={fleet ? 8 : 6} style={{ padding: 0, whiteSpace: "normal" }}>
            <OperationChain trains={sortedTrains} />
          </td>
        </tr>
      )}
    </>
  )
}

function Trains() {

  const {
    selectedDatasetId,
    selectedDataset,
    datasets
  } = useDataset()

  const source = useDataSource()

  // 編成の割り当て（共有ダイヤを見ているときは出さない）
  const siblings = useMemo(() => datasetSiblings(datasets, selectedDataset), [datasets, selectedDataset])
  const fleetState = useFleet(source.isShared ? null : selectedDataset, siblings)
  const formations = useMemo(() => formationList(fleetState.fleet), [fleetState.fleet])
  const [fleetMessage, setFleetMessage] = useState("")

  const [trains, setTrains] =
    useState([])

  const [loading, setLoading] =
    useState(true)

  const [error, setError] =
    useState("")


  useEffect(() => {

    let cancelled = false


    const loadTrains =
      async () => {

        try {

          setLoading(true)
          setError("")


          const snapshot =
            await source.read("trains")


          if (!snapshot) {

            setError(
              "ACTISアカウントにログインしてください。"
            )

            return

          }


          if (
            cancelled
          ) {

            return

          }


          if (
            !snapshot.exists()
          ) {

            setTrains([])

            return

          }


          const data =
            snapshot.val()


          const list =
            Object.entries(
              data
            )
              .filter(
                ([, train]) =>
                  !selectedDatasetId ||
                  train?.datasetId === selectedDatasetId
              )
              .map(
              (
                [id, train]
              ) => ({

                id,

                ...train

              })
            )


          setTrains(
            list
          )

        }

        catch (err) {

          console.error(
            "Trains load error:",
            err
          )


          if (
            !cancelled
          ) {

            setError(
              "列車データを取得できませんでした。"
            )

          }

        }

        finally {

          if (
            !cancelled
          ) {

            setLoading(false)

          }

        }

      }


    loadTrains()


    return () => {

      cancelled = true

    }

  }, [selectedDatasetId, source])


  const operationGroups =
    useMemo(
      () => {

        const groups = {}


        for (
          const train
          of trains
        ) {

          const operation =
            getOperationLabel(
              train
            )


          if (
            !groups[
              operation
            ]
          ) {

            groups[
              operation
            ] = []

          }


          groups[
            operation
          ].push(
            // 本体の運用が途中で切り離される列車は、その駅まで
            train.unyoToIndex !== undefined && train.unyoToIndex !== null
              ? { ...coupledPart(train, { fromIndex: null, toIndex: train.unyoToIndex }), coupledPartOf: undefined }
              : train
          )


          // 増結車の運用: 併結している区間だけを切り出して、その運用にも入れる
          for (const unit of Array.isArray(train.coupledUnits) ? train.coupledUnits : []) {
            const name = String(unit?.unyo || "").trim()
            if (!name) continue
            if (!groups[name]) groups[name] = []
            groups[name].push(coupledPart(train, unit))
          }

        }


        return groups

      },
      [trains]
    )


  const operationNames =
    useMemo(
      () => {

        return Object.keys(
          operationGroups
        ).sort(
          (
            a,
            b
          ) => {

            if (
              a ===
              "運用未設定"
            ) {

              return 1

            }


            if (
              b ===
              "運用未設定"
            ) {

              return -1

            }


            return a.localeCompare(
              b,
              undefined,
              {
                numeric: true
              }
            )

          }
        )

      },
      [operationGroups]
    )


  const configuredCount =
    useMemo(
      () =>
        operationNames.filter(
          operation =>
            operation !==
            "運用未設定"
        ).length,
      [operationNames]
    )


  const unconfiguredCount =
    operationGroups[
      "運用未設定"
    ]?.length || 0


  const operationSpans = useMemo(
    () => operationNames
      .filter(name => name !== "運用未設定")
      .map(name => {
        const spans = operationGroups[name].map(getTrainSpan).filter(Boolean)
        return spans.length
          ? { name, start: Math.min(...spans.map(span => span.start)), end: Math.max(...spans.map(span => span.end)) }
          : { name, start: 0, end: 0 }
      }),
    [operationNames, operationGroups]
  )

  const showFleet = !source.isShared && Boolean(selectedDataset) && Boolean(fleetState.uid)

  const fleetChecks = useMemo(
    () => assignmentIssues({ operations: operationSpans, formations, assign: fleetState.assign, opCars: fleetState.opCars }),
    [operationSpans, formations, fleetState.assign, fleetState.opCars]
  )

  const fleet = useMemo(() => {
    if (!showFleet) return null
    const usedBy = new Map()
    Object.entries(fleetState.assign || {}).forEach(([key, id]) => {
      let name = key
      try { name = decodeURIComponent(key) } catch { /* そのまま */ }
      usedBy.set(id, usedBy.has(id) ? `${usedBy.get(id)}・${name}` : name)
    })
    const write = (paths, done) => fleetState.save(paths)
      .then(() => setFleetMessage(done || ""))
      .catch(saveError => setFleetMessage(`保存できませんでした：${saveError.message}`))
    return {
      formations,
      assign: fleetState.assign,
      opCars: fleetState.opCars,
      usedBy,
      onAssign: (key, id) => write({ [`assign/${key}`]: id }),
      onCars: (key, cars) => write({ [`opCars/${key}`]: cars }),
      autoAssign: () => {
        const result = autoAssign({ operations: operationSpans, formations, assign: fleetState.assign, opCars: fleetState.opCars })
        const count = Object.keys(result).length
        if (!count) {
          setFleetMessage("割り当てられる空いた編成がありません")
          return
        }
        write(Object.fromEntries(Object.entries(result).map(([key, id]) => [`assign/${key}`, id])), `${count} 運用に編成を割り当てました`)
      },
    }
  }, [showFleet, fleetState, formations, operationSpans])

  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get("q") ?? searchParams.get("op") ?? ""
  const [openOperation, setOpenOperation] = useState(() => searchParams.get("op") || null)

  const setQuery = value => {
    const next = new URLSearchParams(searchParams)
    next.delete("op")
    if (value) {
      next.set("q", value)
    } else {
      next.delete("q")
    }
    setSearchParams(next, { replace: true })
  }

  const filteredNames = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return operationNames
    }
    return operationNames.filter(operation =>
      operation.toLowerCase().includes(q) ||
      operationGroups[operation].some(train =>
        String(train.trainNo || "").toLowerCase().includes(q) ||
        String(getDestination(train)).toLowerCase().includes(q)
      )
    )
  }, [query, operationNames, operationGroups])

  const head = (
    <PageHead
      crumbs={["閲覧"]}
      title="運用一覧"
      description="運用ごとの列車のつながりを一覧します。行をクリックで展開、/ キーで検索。"
      actions={
        <button type="button" className="ax-btn" onClick={() => window.print()}>
          <Icon name="staff" size={16} />印刷
        </button>
      }
    />
  )

  if (loading || error) {
    return (
      <div className="trains-page">
        {head}
        <div className="ax-card ax-empty">{loading ? "読み込み中…" : error}</div>
      </div>
    )
  }

  return (
    <div className="trains-page">
      {head}

      <div className="ax-card" style={{ overflow: "hidden" }}>
        <div className="ax-toolbar">
          <label className="ax-field">
            <Icon name="search" size={15} />
            <input
              data-page-search
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="運用名・列車番号・行先で絞り込み"
            />
          </label>
          <span className="count ax-num">
            表示 {filteredNames.length} 件 · 運用 {configuredCount} · 列車 {trains.length}
            {unconfiguredCount > 0 && ` · 運用未設定 ${unconfiguredCount}`}
          </span>
        </div>

        {fleet && (
          <div className="op-checks">
            <div className="op-checks-head">
              <b>編成の割り当て</b>
              <span className="ax-num">編成 {formations.length} · 編成なしの運用 {fleetChecks.unassigned}</span>
              {formations.length === 0
                ? <Link to="/fleet">編成表で編成を作る →</Link>
                : <Link to="/fleet">編成表を開く</Link>}
              {fleetChecks.unassigned > 0 && formations.length > 0 && (
                <button type="button" className="ax-btn sm" onClick={fleet.autoAssign}>空いている編成を順に割り当て</button>
              )}
              {fleetMessage && <span className="fl-sub">{fleetMessage}</span>}
            </div>
            {fleetChecks.issues.length > 0 && (
              <ul>
                {fleetChecks.issues.map((issue, index) => (
                  <li key={index} className={issue.level}>
                    {issue.message}
                    {" "}<button type="button" className="fl-link" onClick={() => setQuery(issue.op)}>この運用を見る</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {filteredNames.length === 0 ? (
          <div className="ax-empty">
            {operationNames.length === 0 ? "列車データがありません。OUD2をアップロードしてください。" : "該当する運用がありません"}
          </div>
        ) : (
          <table className="ax-table">
            <colgroup>
              <col style={{ width: 40 }} />
              <col style={{ width: 110 }} />
              <col style={{ width: 70 }} />
              {fleet && <col style={{ width: 170 }} />}
              {fleet && <col style={{ width: 110 }} />}
              <col style={{ width: 150 }} />
              <col style={{ width: 150 }} />
              <col className="hide-sm" />
            </colgroup>
            <thead>
              <tr>
                <th />
                <th>運用</th>
                <th>列車</th>
                {fleet && <th>編成</th>}
                {fleet && <th>両数</th>}
                <th>開始</th>
                <th className="hide-sm">終了</th>
                <th className="hide-sm">稼働（4:00 – 26:00）</th>
              </tr>
            </thead>
            <tbody>
              {filteredNames.map(operation => (
                <OperationRow
                  key={operation}
                  operation={operation}
                  trains={operationGroups[operation]}
                  open={openOperation === operation}
                  onToggle={() => setOpenOperation(value => (value === operation ? null : operation))}
                  fleet={fleet}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

export default Trains