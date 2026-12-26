import { Link } from "react-router-dom"
import { useDiaSec, useEvent } from "../../context/EventContext"
import { eventPath } from "../../context/ShareContext"
import { formatDia, isRealClock } from "../../event/eventClock"
import "./event.css"

export const EVENT_STATES = { ready: "開始前", running: "運転中", ended: "終了" }

// 運転会のどのページでも上に出す、共通の時計
function EventBar() {
  const { eventId, meta, clock } = useEvent()
  const sec = useDiaSec()
  if (!eventId || !meta || !clock) return null

  return (
    <div className={`event-bar is-${clock.state}`}>
      <span className="event-state">{EVENT_STATES[clock.state] || ""}</span>
      <Link className="event-bar-title" to={eventPath(eventId)}>{meta.title}</Link>
      {isRealClock(meta) && <span className="event-bar-mode">現実の時刻</span>}
      <time className="event-bar-clock" aria-label="運転会の時刻">{formatDia(sec ?? NaN)}</time>
    </div>
  )
}

export default EventBar
