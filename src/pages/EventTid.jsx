import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { ref, set } from "firebase/database"
import { database } from "../firebase/config"
import { eventPath, useShare } from "../context/ShareContext"
import { useDiaSec } from "../context/EventContext"
import { useEventRun } from "../event/useDesk"
import { formatDia } from "../event/eventClock"
import { delayMinutes, destinationOf, timelineOf, trainKeyOf, typeOf } from "../event/runState"
import { HALF, betweenY, placeTrain, tidLayout } from "../event/tidLayout"
import { useDarkView } from "../components/event/useDarkView"
import "../components/event/tid.css"

const WIDTH = 92, HEIGHT = 34

// 線路。列車が動いても描き直さない
function Tracks({ layout, single, onToggle }) {
  return layout.pieces.map((piece, pieceIndex) => {
    const cells = Array.from({ length: piece.hi - piece.lo + 1 }, (_, i) => layout.cells.get(`${piece.lineIndex}_${piece.lo + i}`).find(cell => cell.piece === piece))
    return (
      <g key={pieceIndex}>
        {cells.slice(0, -1).map((cell, i) => {
          const next = cells[i + 1], one = single[cell.key]
          const left = cell.x + HALF, right = next.x - HALF
          const path = (y0, y1, mid) => `M${left} ${y0} L${left + 14} ${mid} L${right - 14} ${mid} L${right} ${y1}`
          return (
            <g key={cell.key}>
              <path className="tid-track" d={path(cell.downY, next.downY, betweenY(cell, next, "Kudari", one))} />
              <path className="tid-track" d={path(cell.upY, next.upY, betweenY(cell, next, "Nobori", one))} />
              {onToggle && (
                <foreignObject x={left + 4} y={(cell.downY + cell.upY) / 2 - 16} width={right - left - 8} height="32">
                  <button type="button" className="tid-toggle" aria-pressed={Boolean(one)} onClick={() => onToggle(cell.key, !one)} aria-label={`${cell.name}と${next.name}の間`}>{one ? "単線" : "複線"}</button>
                </foreignObject>
              )}
            </g>
          )
        })}
        {cells.map((cell, i) => {
          const top = Math.min(...cell.tracks.map(track => track.y)), bottom = Math.max(...cell.tracks.map(track => track.y))
          return (
            <g key={cell.key} className={cell.repeat ? "tid-repeat" : ""}>
              {cell.tracks.map(track => {
                // 本線でない番線は、近いほうの本線から分かれる
                const main = Math.abs(track.y - cell.downY) <= Math.abs(track.y - cell.upY) ? cell.downY : cell.upY
                return (
                  <g key={track.name}>
                    <path className={track.main ? "tid-track" : "tid-track is-side"} d={track.main ? `M${cell.x - HALF} ${track.y} H${cell.x + HALF}` : `M${cell.x - HALF} ${main} L${cell.x - HALF + 12} ${track.y} H${cell.x + HALF - 12} L${cell.x + HALF} ${main}`} />
                    <text className="tid-no" x={cell.x - HALF + 15} y={track.y - 4}>{track.name}</text>
                  </g>
                )
              })}
              <text className="tid-station" x={cell.x} y={top - 25} textAnchor="middle">{cell.name}</text>
              {piece.continues && i === cells.length - 1 && <text className="tid-note" x={cell.x} y={bottom + 24} textAnchor="middle">下の段へ</text>}
              {cell.repeat && <text className="tid-note" x={cell.x} y={bottom + 24} textAnchor="middle">上の段から</text>}
            </g>
          )
        })}
      </g>
    )
  })
}

function EventTid() {
  const run = useEventRun()
  const { data } = useShare()
  const sec = useDiaSec()
  const { eventId, meta, clock, isOwner, trains, delays, desk } = run
  const [dark, toggleDark] = useDarkView()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState("")

  const lines = useMemo(() => Object.values(data?.lines || {}).filter(line => line?.stations?.length > 1), [data])
  const layout = useMemo(() => tidLayout(lines, trains), [lines, trains])
  const items = useMemo(() => trains.map(train => ({ key: trainKeyOf(train), train, line: timelineOf(train, meta) })).filter(item => item.line.length > 1), [trains, meta])
  if (!meta || !clock) return <div className={`tid-page ${dark ? "is-dark" : ""}`}><p className="tid-empty">読み込み中…</p></div>

  const single = meta.tidSingle || {}
  const toggle = (key, on) => {
    setError("")
    set(ref(database, `sessions/${eventId}/meta/tidSingle/${key}`), on || null).catch(() => setError("保存できませんでした。"))
  }
  const placed = sec === null || clock.state === "ended" ? [] : items.flatMap(item => {
    const state = delays.get(item.key)
    const place = placeTrain({ ...item, sec, state, lines, layout, single })
    return place ? [{ ...item, ...place, late: delayMinutes(state?.sec), reported: Boolean(state?.mark) }] : []
  })
  // 同じ番線に2本いるとき（折返しの前後・併合など）は少しずらす
  const used = new Map()
  for (const item of placed) {
    const spot = `${Math.round(item.x / 40)}_${Math.round(item.y)}`
    item.shift = used.get(spot) || 0
    used.set(spot, item.shift + 1)
  }
  const alarms = desk.alarms.filter(alarm => !alarm.cleared)
  const alarmTrains = new Set(alarms.map(alarm => alarm.trainNo).filter(Boolean))

  return (
    <div className={`tid-page ${dark ? "is-dark" : ""}`}>
      <header className="tid-head">
        <div><h1>{meta.title}</h1><p>位置はダイヤと乗務員の報告からの推定です。線路は簡略図です。</p></div>
        <ul aria-label="色の意味"><li className="is-ok">定時</li><li className="is-late">遅れ</li></ul>
        <nav>
          {isOwner && <button type="button" aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? "設定を終える" : "単線・複線の設定"}</button>}
          <button type="button" onClick={toggleDark}>{dark ? "白い画面" : "暗い画面"}</button>
          <button type="button" onClick={() => document.documentElement.requestFullscreen?.()}>全画面</button>
          <Link to={eventPath(eventId)}>運転会のページ</Link>
        </nav>
        <time>{formatDia(sec ?? NaN)}</time>
      </header>
      {alarms.length > 0 && <p className="tid-alarm" role="alert">防護無線 発報中　{alarms[0].trainNo ? `${alarms[0].trainNo}　${alarms[0].place || ""}` : "全列車に停止の指示"}</p>}
      {error && <p className="tid-alarm" role="alert">{error}</p>}
      {editing && <p className="tid-hint">駅の間のボタンを押すと、単線と複線が切り替わります。開いている全員の画面に反映されます。</p>}
      {clock.state !== "running" && <p className="tid-hint">{clock.state === "ended" ? "本日の運転は終了しました" : "運転開始前です"}</p>}

      <div className="tid-map">
        <svg viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ "--ratio": layout.width / Math.max(1, layout.height), minWidth: Math.min(1100, layout.width * 0.72) }} role="img" aria-label="列車の位置">
          <Tracks layout={layout} single={single} onToggle={editing ? toggle : null} />
          {placed.map(item => {
            const nobori = item.train.direction === "Nobori"
            const left = -WIDTH / 2, right = WIDTH / 2, half = HEIGHT / 2
            return (
              <g key={item.key} className={`tid-train ${item.late > 0 ? "is-late" : ""} ${alarmTrains.has(String(item.train.trainNo)) ? "is-alarm" : ""}`} style={{ transform: `translate(${item.x + item.shift * 14}px, ${item.y + item.shift * 18}px)` }}>
                <title>{`${item.train.trainNo} ${typeOf(item.train)} ${destinationOf(item.train)}ゆき${item.late > 0 ? ` ${item.late}分遅れ` : ""}`}</title>
                <path d={nobori ? `M${left - 11} 0 L${left} ${-half} H${right} V${half} H${left} Z` : `M${right + 11} 0 L${right} ${-half} H${left} V${half} H${right} Z`} />
                <text className="tid-train-no" textAnchor="middle" y="-2">{item.train.trainNo}{item.late > 0 && ` +${item.late}`}</text>
                <text className="tid-train-dest" textAnchor="middle" y="12">{typeOf(item.train).slice(0, 4)} {destinationOf(item.train).slice(0, 5)}</text>
              </g>
            )
          })}
        </svg>
        {!lines.length && <p className="tid-empty">このダイヤには路線の情報がありません。</p>}
      </div>
    </div>
  )
}

export default EventTid
