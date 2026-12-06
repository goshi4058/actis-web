import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { onAuthStateChanged } from "firebase/auth"
import { get, ref } from "firebase/database"

import { auth, database } from "../firebase/config"
import { useDataset } from "../context/DatasetContext"
import Icon from "../components/shell/Icon.jsx"
import PageHead from "../components/shell/PageHead.jsx"
import {
  DAY_LENGTH,
  DAY_START,
  formatSec,
  lineColor,
  lineDash,
  stationGaps,
  stationOffsets,
  timeToSec,
  trainEnds,
  trainPoints,
} from "../utils/diagramCalc"
import "./Diagram.css"

// 配置（px）
const LEFT = 116 // 駅名の列
const TOP = 30 // 時刻の見出し
const PAD = 14 // 線の上下の余白

// 横の拡大率（1時間あたりの px）と縦の拡大率（運転時分1分あたりの px）
const H_STEPS = [60, 90, 120, 180, 240, 360, 480, 720, 960, 1440, 2160]
const V_MIN = 3
const V_MAX = 80

function getCurrentUser() {
  return new Promise(resolve => {
    if (auth.currentUser) {
      resolve(auth.currentUser)
      return
    }
    const unsubscribe = onAuthStateChanged(auth, user => {
      unsubscribe()
      resolve(user)
    })
  })
}

function nowSec() {
  const d = new Date()
  const sec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()
  return sec < DAY_START ? sec + DAY_LENGTH : sec
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function operationOf(train) {
  return String(train?.unyo || train?.operationNo || train?.unyoNo || "").trim()
}

function Diagram() {
  const { selectedDatasetId } = useDataset()

  const [lines, setLines] = useState([])
  const [trains, setTrains] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const [lineId, setLineId] = useState("")
  const [direction, setDirection] = useState("both")
  const [hiddenTypes, setHiddenTypes] = useState(() => new Set())
  const [hScale, setHScale] = useState(360)
  const [vScale, setVScale] = useState(12)
  const [hoverId, setHoverId] = useState("")
  const [selectedId, setSelectedId] = useState("")
  const [now, setNow] = useState(nowSec)

  const scrollRef = useRef(null)
  const anchorRef = useRef(null) // 拡大縮小の前後で見ている時刻を保つ
  const fittedRef = useRef("") // 縦の自動調整・最初のスクロールを済ませた路線

  // ---------- 読み込み ----------
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        setLoading(true)
        setError("")
        const user = await getCurrentUser()
        if (!user) {
          setError("ACTISアカウントにログインしてください。")
          return
        }
        const [linesSnap, trainsSnap] = await Promise.all([
          get(ref(database, `users/${user.uid}/lines`)),
          get(ref(database, `users/${user.uid}/trains`)),
        ])
        if (cancelled) return
        const sameDataset = value =>
          !selectedDatasetId || String(value?.datasetId || "") === String(selectedDatasetId)
        const lineList = Object.entries(linesSnap.exists() ? linesSnap.val() : {})
          .filter(([, value]) => sameDataset(value))
          .map(([id, value]) => ({ id, ...value }))
        const trainList = Object.values(trainsSnap.exists() ? trainsSnap.val() : {}).filter(sameDataset)
        setLines(lineList)
        setTrains(trainList)
        setLineId(lineList[0]?.id || "")
        setSelectedId("")
        setHiddenTypes(new Set())
        fittedRef.current = ""
      } catch (err) {
        console.error("Diagram load error:", err)
        if (!cancelled) setError(`ダイヤデータを取得できませんでした：${err.message}`)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [selectedDatasetId])

  useEffect(() => {
    const timer = setInterval(() => setNow(nowSec()), 30000)
    return () => clearInterval(timer)
  }, [])

  // ---------- 路線と列車 ----------
  const line = lines.find(item => item.id === lineId) || lines[0] || null
  const stations = useMemo(() => (Array.isArray(line?.stations) ? line.stations : []), [line])

  // この路線の列車（線の点つき）
  const items = useMemo(() => {
    if (!line) return []
    const count = stations.length
    return trains
      .filter(train => lines.length <= 1 || !train?.sourceFile || train.sourceFile === line.fileName)
      .map(train => {
        const points = trainPoints(train, count)
        return {
          id: String(train.trainId || `${train.direction}_${train.trainNo}`),
          train,
          points,
          color: lineColor(train),
          dash: lineDash(train.diagramStyle),
          bold: train.diagramBold === true,
          type: String(train.type || "種別なし"),
        }
      })
      .filter(item => item.points.length >= 2)
  }, [trains, lines.length, line, stations.length])

  // 駅の縦位置（最短所要時間に比例。全列車から計算するので、絞り込んでも駅の位置は変わらない）
  const offsets = useMemo(
    () => stationOffsets(stationGaps(items.map(item => item.points), stations.length)),
    [items, stations.length]
  )
  const totalRun = offsets[offsets.length - 1] || 0

  // 種別の凡例（出てくる順）
  const types = useMemo(() => {
    const map = new Map()
    items.forEach(item => {
      if (!map.has(item.type)) map.set(item.type, { name: item.type, color: item.color, count: 0 })
      map.get(item.type).count++
    })
    return [...map.values()]
  }, [items])

  const visible = useMemo(
    () =>
      items.filter(
        item =>
          (direction === "both" || item.train.direction === direction) && !hiddenTypes.has(item.type)
      ),
    [items, direction, hiddenTypes]
  )

  // 横の範囲: 4:00 から 24時間。日付をまたいで走る列車があれば延ばす
  const domainStart = DAY_START
  const domainEnd = useMemo(() => {
    let end = DAY_START + DAY_LENGTH
    items.forEach(item => {
      end = Math.max(end, item.points[item.points.length - 1].sec)
    })
    return Math.ceil(end / 3600) * 3600
  }, [items])

  const width = ((domainEnd - domainStart) / 3600) * hScale
  const height = PAD * 2 + (totalRun / 60) * vScale
  const x = sec => ((sec - domainStart) / 3600) * hScale
  const y = station => PAD + ((offsets[station] || 0) / 60) * vScale

  // ---------- 最初の表示: 縦を枠に合わせ、最初の列車の少し前へ ----------
  const fitVertical = () => {
    const box = scrollRef.current
    if (!box || !totalRun) return
    const available = box.clientHeight - TOP - PAD * 2 - 18
    setVScale(clamp(Math.floor((available / (totalRun / 60)) * 10) / 10, V_MIN, V_MAX))
  }

  useLayoutEffect(() => {
    if (!line || !items.length || fittedRef.current === line.id) return
    fittedRef.current = line.id
    fitVertical()
    const first = Math.min(...items.map(item => item.points[0].sec))
    const box = scrollRef.current
    if (box) box.scrollLeft = Math.max(0, x(first - 10 * 60))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, items])

  // ---------- 拡大・縮小 ----------
  const zoomH = (nextScale, clientX) => {
    const box = scrollRef.current
    if (!box || nextScale === hScale) return
    const rect = box.getBoundingClientRect()
    const viewX = clientX === undefined ? (box.clientWidth - LEFT) / 2 : clientX - rect.left - LEFT
    const sec = domainStart + ((box.scrollLeft + viewX) / hScale) * 3600
    anchorRef.current = { sec, viewX }
    setHScale(nextScale)
  }

  const stepH = (dir, clientX) => {
    const index = H_STEPS.findIndex(step => step >= hScale)
    const current = index === -1 ? H_STEPS.length - 1 : index
    zoomH(H_STEPS[clamp(current + dir, 0, H_STEPS.length - 1)], clientX)
  }

  const stepV = dir => setVScale(value => clamp(Math.round(value * (dir > 0 ? 1.25 : 0.8) * 10) / 10, V_MIN, V_MAX))

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    const box = scrollRef.current
    if (!anchor || !box) return
    anchorRef.current = null
    box.scrollLeft = Math.max(0, ((anchor.sec - domainStart) / 3600) * hScale - anchor.viewX)
  }, [hScale, domainStart])

  // Ctrl/⌘ + ホイールで横の拡大・縮小（ページのズームを止めるため passive: false）
  const stepHRef = useRef(stepH)
  stepHRef.current = stepH
  useEffect(() => {
    const box = scrollRef.current
    if (!box) return
    const onWheel = event => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      stepHRef.current(event.deltaY < 0 ? 1 : -1, event.clientX)
    }
    box.addEventListener("wheel", onWheel, { passive: false })
    return () => box.removeEventListener("wheel", onWheel)
  }, [loading])

  const jumpTo = hour => {
    const box = scrollRef.current
    if (box) box.scrollTo({ left: Math.max(0, x(hour * 3600) - 24), behavior: "smooth" })
  }

  const toggleType = name => {
    setHiddenTypes(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  // ---------- 目盛り ----------
  const grid = useMemo(() => {
    const minor = hScale >= 720 ? 2 * 60 : hScale >= 180 ? 10 * 60 : 30 * 60
    const result = []
    for (let sec = domainStart; sec <= domainEnd; sec += minor) {
      const kind = sec % 3600 === 0 ? "hour" : sec % 1800 === 0 ? "half" : sec % 600 === 0 ? "ten" : "fine"
      result.push({ sec, kind })
    }
    return result
  }, [hScale, domainStart, domainEnd])

  const showMinuteLabels = hScale >= 360
  const showTrainNo = hScale >= 240

  // ---------- 列車の線 ----------
  const drawn = useMemo(
    () =>
      visible.map(item => {
        const pts = item.points.map(point => [x(point.sec), y(point.station)])
        const d = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join("")
        // 列車番号は最初に駅を移動する区間の中ほどに、線の傾きに合わせて置く
        let label = null
        for (let i = 1; i < pts.length; i++) {
          if (item.points[i].station === item.points[i - 1].station) continue
          const [x1, y1] = pts[i - 1]
          const [x2, y2] = pts[i]
          const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
          label = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, angle }
          break
        }
        return { ...item, d, label }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, hScale, vScale, offsets]
  )

  // 絞り込みで隠れた列車は選択していないものとして扱う
  const selected = visible.find(item => item.id === selectedId) || null
  const focusId = hoverId || selected?.id || ""
  const ends = selected ? trainEnds(selected.train, selected.points, stations) : null

  // ---------- 表示 ----------
  const head = (
    <PageHead
      crumbs={["閲覧"]}
      title="ダイヤグラム"
      description={
        loading || error || !line
          ? "列車の運行を時間と駅の図で表示します。"
          : `${line.name || line.railwayName || "路線"} · ${visible.length}本を表示中（全${items.length}本）`
      }
      actions={
        <Link className="ax-btn" to="/timetable">
          <Icon name="clock" size={16} />駅時刻表
        </Link>
      }
    />
  )

  if (loading || error) {
    return (
      <div className="dg-page">
        {head}
        <div className="ax-card ax-empty">{loading ? "読み込み中…" : error}</div>
      </div>
    )
  }

  if (!line || stations.length < 2) {
    return (
      <div className="dg-page">
        {head}
        <div className="ax-card ax-empty">
          表示できる路線がありません。<Link className="ax-link" to="/upload">OUD2をアップロード</Link>してください。
        </div>
      </div>
    )
  }

  const hours = []
  for (let sec = Math.ceil(domainStart / 3600) * 3600; sec < domainEnd; sec += 3600) hours.push(sec / 3600)

  return (
    <div className="dg-page">
      {head}

      <div className="ax-card dg-card">
        <div className="ax-toolbar dg-toolbar">
          {lines.length > 1 && (
            <select className="ax-select" value={line.id} onChange={event => { setLineId(event.target.value); setSelectedId("") }} aria-label="路線">
              {lines.map(item => (
                <option key={item.id} value={item.id}>{item.name || item.railwayName || "路線"}</option>
              ))}
            </select>
          )}

          <div className="ax-seg" role="group" aria-label="方向">
            <button type="button" className={direction === "both" ? "on" : ""} onClick={() => setDirection("both")}>上下</button>
            <button type="button" className={direction === "Kudari" ? "on" : ""} onClick={() => setDirection("Kudari")}>{line.downAlias || "下り"}</button>
            <button type="button" className={direction === "Nobori" ? "on" : ""} onClick={() => setDirection("Nobori")}>{line.upAlias || "上り"}</button>
          </div>

          <select className="ax-select" value="" onChange={event => event.target.value && jumpTo(Number(event.target.value))} aria-label="時刻へ移動">
            <option value="">時刻へ移動…</option>
            {hours.map(hour => (
              <option key={hour} value={hour}>{hour % 24}時台</option>
            ))}
          </select>

          <div className="dg-zoom" aria-label="拡大・縮小">
            <span>横</span>
            <button type="button" className="ax-icon-btn" onClick={() => stepH(-1)} disabled={hScale <= H_STEPS[0]} aria-label="横を縮小">−</button>
            <button type="button" className="ax-icon-btn" onClick={() => stepH(1)} disabled={hScale >= H_STEPS[H_STEPS.length - 1]} aria-label="横を拡大">＋</button>
            <span>縦</span>
            <button type="button" className="ax-icon-btn" onClick={() => stepV(-1)} disabled={vScale <= V_MIN} aria-label="縦を縮小">−</button>
            <button type="button" className="ax-icon-btn" onClick={() => stepV(1)} disabled={vScale >= V_MAX} aria-label="縦を拡大">＋</button>
            <button type="button" className="ax-btn dg-fit" onClick={fitVertical}>縦を合わせる</button>
          </div>
        </div>

        {types.length > 0 && (
          <div className="dg-legend">
            {types.map(type => (
              <button
                key={type.name}
                type="button"
                className={hiddenTypes.has(type.name) ? "off" : ""}
                onClick={() => toggleType(type.name)}
                title={hiddenTypes.has(type.name) ? "表示する" : "隠す"}
              >
                <i style={{ background: type.color }} />
                {type.name}
                <small>{type.count}</small>
              </button>
            ))}
            <span className="dg-hint">Ctrl/⌘＋ホイールで横に拡大・縮小 · 線をクリックで列車の詳細</span>
          </div>
        )}

        <div className="dg-wrap">
          <div className="dg-scroll" ref={scrollRef}>
            <div
              className="dg-grid"
              style={{ gridTemplateColumns: `${LEFT}px ${width}px`, gridTemplateRows: `${TOP}px ${height}px` }}
            >
              <div className="dg-corner" />

              {/* 時刻の見出し */}
              <svg className="dg-time" width={width} height={TOP}>
                {grid.map(({ sec, kind }) => {
                  if (kind === "hour") {
                    return (
                      <g key={sec}>
                        <line x1={x(sec)} x2={x(sec)} y1={TOP - 9} y2={TOP} className="dg-tick-hour" />
                        <text x={x(sec) + 4} y={TOP - 11} className="dg-hour">{(sec / 3600) % 24}</text>
                      </g>
                    )
                  }
                  if (kind === "fine") return null
                  return (
                    <g key={sec}>
                      <line x1={x(sec)} x2={x(sec)} y1={TOP - 5} y2={TOP} className="dg-tick" />
                      {showMinuteLabels && (
                        <text x={x(sec) + 2} y={TOP - 7} className="dg-min">{(sec % 3600) / 60}</text>
                      )}
                    </g>
                  )
                })}
                {now >= domainStart && now <= domainEnd && (
                  <g>
                    <rect x={x(now) - 19} y={1} width={38} height={14} rx={3} className="dg-now-tag" />
                    <text x={x(now)} y={11.5} className="dg-now-text">{formatSec(now, false)}</text>
                  </g>
                )}
              </svg>

              {/* 駅名 */}
              <svg className="dg-stations" width={LEFT} height={height}>
                {stations.map((station, index) => (
                  <text
                    key={`${station.name}-${index}`}
                    x={LEFT - 10}
                    y={y(index) + 4}
                    className={station.scale === "Ekikibo_Syuyou" ? "dg-st main" : "dg-st"}
                  >
                    {station.name}
                  </text>
                ))}
              </svg>

              {/* 本体 */}
              <svg
                className={`dg-plot${focusId ? " has-focus" : ""}`}
                width={width}
                height={height}
              >
                <rect x={0} y={0} width={width} height={height} className="dg-bg" onClick={() => setSelectedId("")} />

                {grid.map(({ sec, kind }) => (
                  <line key={sec} x1={x(sec)} x2={x(sec)} y1={0} y2={height} className={`dg-v ${kind}`} />
                ))}
                {stations.map((station, index) => (
                  <line
                    key={`${station.name}-${index}`}
                    x1={0}
                    x2={width}
                    y1={y(index)}
                    y2={y(index)}
                    className={station.scale === "Ekikibo_Syuyou" ? "dg-h main" : "dg-h"}
                  />
                ))}

                {drawn.map(item => {
                  const focused = item.id === focusId
                  return (
                    <g
                      key={item.id}
                      className={`dg-train${focused ? " focus" : ""}`}
                      style={{ "--c": item.color }}
                      onMouseEnter={() => setHoverId(item.id)}
                      onMouseLeave={() => setHoverId(current => (current === item.id ? "" : current))}
                      onClick={() => setSelectedId(current => (current === item.id ? "" : item.id))}
                    >
                      <path d={item.d} className="dg-hit" />
                      <path
                        d={item.d}
                        className="dg-line"
                        strokeDasharray={item.dash}
                        strokeWidth={item.bold ? 2.2 : 1.3}
                      />
                      {showTrainNo && item.label && (
                        <text
                          className="dg-no"
                          transform={`translate(${item.label.x.toFixed(1)} ${item.label.y.toFixed(1)}) rotate(${item.label.angle.toFixed(1)})`}
                          y={-3}
                        >
                          {item.train.trainNo}
                        </text>
                      )}
                      <title>
                        {`${item.train.trainNo} ${item.train.type || ""}`}
                        {(() => {
                          const e = trainEnds(item.train, item.points, stations)
                          return e ? `\n${e.from} ${formatSec(e.fromSec)} → ${e.to} ${formatSec(e.toSec)}` : ""
                        })()}
                      </title>
                    </g>
                  )
                })}

                {now >= domainStart && now <= domainEnd && (
                  <line x1={x(now)} x2={x(now)} y1={0} y2={height} className="dg-now" />
                )}
              </svg>
            </div>
          </div>

          {selected && ends && (
            <aside className="dg-panel" aria-label="列車の詳細">
              <div className="dg-panel-head">
                <span className="dg-panel-type" style={{ "--c": selected.color }}>{selected.train.type || "種別なし"}</span>
                <b className="ax-num">{selected.train.trainNo}</b>
                <button type="button" className="ax-icon-btn" onClick={() => setSelectedId("")} aria-label="閉じる">×</button>
              </div>
              <div className="dg-panel-route">
                {ends.from} <span className="ax-num">{formatSec(ends.fromSec)}</span> → {ends.to}{" "}
                <span className="ax-num">{formatSec(ends.toSec)}</span>
              </div>
              {operationOf(selected.train) && (
                <div className="dg-panel-meta">運用 {operationOf(selected.train)}</div>
              )}
              <div className="dg-panel-times">
                {(selected.train.stations || []).map((row, index) => (
                  <div key={`${row.name}-${index}`} className={row.isPass ? "pass" : ""}>
                    <span>{row.name}</span>
                    <span className="ax-num">
                      {row.isPass && !row.arrival && !row.departure
                        ? "レ"
                        : [row.arrival, row.departure]
                          .filter(Boolean)
                          .map(value => formatSec(timeToSec(value)))
                          .join("–")}
                    </span>
                  </div>
                ))}
              </div>
              <div className="dg-panel-actions">
                {selected.train.trainId && (
                  <Link className="ax-btn" to={`/staff/${encodeURIComponent(selected.train.trainId)}`}>
                    <Icon name="staff" size={16} />スタフ
                  </Link>
                )}
                {operationOf(selected.train) && (
                  <Link className="ax-btn" to={`/trains?op=${encodeURIComponent(operationOf(selected.train))}`}>
                    <Icon name="train" size={16} />運用一覧
                  </Link>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}

export default Diagram
