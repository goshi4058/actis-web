import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { onValue, ref } from "firebase/database"
import { database } from "../firebase/config"
import { useDataset } from "../context/DatasetContext"
import { eventPath } from "../context/ShareContext"
import { readDatasetNode } from "../data/datasetStore"
import PageHead from "../components/shell/PageHead.jsx"
import ClockModeField from "../components/event/ClockModeField.jsx"
import { hasRosters } from "../event/unitRosters"
import MethodsField from "../components/event/MethodsField.jsx"
import { DEFAULT_METHODS } from "../event/assign"
import Icon from "../components/shell/Icon.jsx"
import { datasetLabel } from "../components/shell/navConfig.js"
import { useAuthUser } from "../components/shell/useAuthUser.js"
import { DAY_LENGTH } from "../utils/diagramCalc"
import { daySec, defaultWindow, formatPlanned, formatSpan, toTimeValue } from "../event/eventClock"
import { createEvent } from "../event/eventStore"

// これより長いダイヤは「1日分」とみなし、時間帯を選ぶよう案内する
const LONG_SPAN = 5 * 3600

function CreateForm({ user }) {
  const navigate = useNavigate()
  const { datasets, selectedDatasetId } = useDataset()
  const [title, setTitle] = useState("")
  const [planned, setPlanned] = useState("")
  const [clockMode, setClockMode] = useState("dia")
  const [methods, setMethods] = useState(DEFAULT_METHODS)
  const [pickedId, setPickedId] = useState("")
  const [range, setRange] = useState({ id: "", full: null, start: "", end: "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const dataset = datasets.find(item => item.id === (pickedId || selectedDatasetId)) || datasets[0]
  const datasetId = dataset?.id || ""

  // 時間帯は、選んだダイヤの最初の列車から最後の列車までを入れておく
  useEffect(() => {
    if (!datasetId) return undefined
    let active = true
    readDatasetNode(user.uid, "trains", datasetId)
      .then(trains => {
        if (!active) return
        const full = defaultWindow(Object.values(trains))
        setRange({ id: datasetId, full, start: full ? toTimeValue(full.start) : "", end: full ? toTimeValue(full.end) : "" })
        setError("")
      })
      .catch(err => { if (active) setError(`ダイヤを読み込めませんでした: ${err.message}`) })
    return () => { active = false }
  }, [user.uid, datasetId])

  const ready = range.id === datasetId
  const start = daySec(range.start)
  let end = daySec(range.end)
  // 終わりが 4:00 をまたぐとき（23:00〜5:00 など）
  if (start >= 0 && end >= 0 && end <= start) end += DAY_LENGTH
  const span = start >= 0 && end >= 0 ? end - start : 0

  // 現実の時刻で動かすのに、開始予定とダイヤの開始時刻が30分より離れている
  const plannedSec = planned ? daySec(planned.slice(11, 16)) : -1
  const gap = Math.abs(plannedSec - start) % DAY_LENGTH
  const mismatch = clockMode === "real" && plannedSec >= 0 && start >= 0 && Math.min(gap, DAY_LENGTH - gap) > 1800

  const byUnit = Boolean(dataset) && !hasRosters(dataset.crewRosters)

  const submit = async event => {
    event.preventDefault()
    if (!dataset || !ready || !span) return
    setBusy(true)
    setError("")
    try {
      const id = await createEvent({
        user,
        title: title.trim(),
        plannedAt: planned ? new Date(planned).getTime() : null,
        diaStart: start,
        diaEnd: end,
        clockMode,
        methods,
        dataset,
        datasetName: datasetLabel(dataset),
      })
      navigate(eventPath(id))
    } catch (err) {
      console.error("Event create error:", err)
      setError(`運転会を作れませんでした: ${err.message}`)
      setBusy(false)
    }
  }

  if (!datasets.length) {
    return <p className="event-hint">運転会にはダイヤが必要です。<Link to="/upload">OUD2をアップロード</Link>してください。</p>
  }

  return (
    <form className="event-form" onSubmit={submit}>
      <label className="event-form-field">
        運転会の名前
        <input value={title} maxLength={60} required placeholder="例: 年始運転会" onChange={event => setTitle(event.target.value)} />
      </label>
      <label className="event-form-field">
        開始予定（あとで決めるなら空欄）
        <input type="datetime-local" value={planned} onChange={event => setPlanned(event.target.value)} />
      </label>
      <label className="event-form-field wide">
        ダイヤ
        <select value={datasetId} onChange={event => setPickedId(event.target.value)}>
          {datasets.map(item => <option key={item.id} value={item.id}>{datasetLabel(item)}</option>)}
        </select>
      </label>
      <ClockModeField value={clockMode} onChange={setClockMode} />
      <label className="event-form-field">
        ダイヤの開始時刻
        <input type="time" step="1" required value={ready ? range.start : ""} onChange={event => setRange({ ...range, start: event.target.value })} />
      </label>
      <label className="event-form-field">
        ダイヤの終了時刻
        <input type="time" step="1" required value={ready ? range.end : ""} onChange={event => setRange({ ...range, end: event.target.value })} />
      </label>
      <p className="event-hint wide">
        {!ready ? "ダイヤを読み込んでいます…"
          : !range.full ? "このダイヤには時刻のある列車がありません。"
            : `${formatSpan(span)}の運転会になります。${span > LONG_SPAN ? "1日分のダイヤのようです。使う時間帯だけに縮められます。" : ""}`}
      </p>
      {mismatch && (
        <p className="event-hint wide" role="status">
          開始予定が {planned.slice(11, 16)}、ダイヤの開始が {toTimeValue(start).slice(0, 5)} です。このままだと、始まる時刻がダイヤの開始と合いません。時刻を見直すか「ダイヤの時刻から始める」を選んでください。
        </p>
      )}
      <MethodsField value={methods} unitWord={byUnit ? "運用" : "行路"} onChange={setMethods} />
      {byUnit && <p className="event-hint wide">このダイヤには行路がないので、運用ごとに人を割り当てます。</p>}
      {error && <p className="event-error wide" role="alert">{error}</p>}
      <div className="wide">
        <button type="submit" className="ax-btn primary" disabled={busy || !ready || !span || !title.trim()}>
          {busy ? "作成中…" : "運転会を作る"}
        </button>
      </div>
    </form>
  )
}

function Events() {
  const { user } = useAuthUser()
  const [state, setState] = useState({ uid: "", items: null, error: "" })
  const uid = user?.uid || ""

  useEffect(() => {
    if (!uid) return undefined
    return onValue(
      ref(database, `users/${uid}/events`),
      snapshot => setState({ uid, items: snapshot.val() || {}, error: "" }),
      error => setState({ uid, items: {}, error: `一覧を読み込めませんでした: ${error.message}` })
    )
  }, [uid])

  const events = useMemo(() => (state.uid === uid && state.items
    ? Object.entries(state.items)
      .map(([id, item]) => ({ id, ...item }))
      .sort((a, b) => (b.plannedAt || b.createdAt || 0) - (a.plannedAt || a.createdAt || 0))
    : null), [state, uid])

  if (!user) return null

  return (
    <div>
      <PageHead title="運転会" description="全員が同じ時計で動く運転会を開きます。" />
      {state.error && <p className="event-error" role="alert">{state.error}</p>}

      <section className="ax-card event-card">
        <div className="ax-card-head"><h2>新しい運転会</h2></div>
        <div className="ax-card-body"><CreateForm user={user} /></div>
      </section>

      <section className="ax-card event-card">
        <div className="ax-card-head"><h2>主催する運転会</h2></div>
        {!events ? <div className="ax-empty">読み込み中…</div>
          : !events.length ? <div className="ax-empty">まだ運転会がありません</div>
            : (
              <ul className="event-list">
                {events.map(item => (
                  <li key={item.id}>
                    <Link className="event-list-main" to={eventPath(item.id)}>
                      <b>{item.title}</b>
                      <small>{formatPlanned(item.plannedAt)} / {item.datasetName}</small>
                    </Link>
                    <Icon name="chevRight" size={16} className="ax-muted" />
                  </li>
                ))}
              </ul>
            )}
      </section>
    </div>
  )
}

export default Events
