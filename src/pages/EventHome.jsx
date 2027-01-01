import { useEffect, useMemo, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { eventPath, useShare } from "../context/ShareContext"
import { useDiaSec, useEvent } from "../context/EventContext"
import PageHead from "../components/shell/PageHead.jsx"
import CrewPanel from "../components/event/CrewPanel.jsx"
import JoinCard from "../components/event/JoinCard.jsx"
import { useAuthUser } from "../components/shell/useAuthUser.js"
import { eventRosters } from "../event/assign"
import { useEventPeople } from "../event/useEventPeople"
import ClockModeField from "../components/event/ClockModeField.jsx"
import Icon from "../components/shell/Icon.jsx"
import { SHARE_NAV_ITEMS } from "../components/shell/navConfig.js"
import { daySec, diaSecAt, formatDia, formatPlanned, formatSpan, isRealClock, toTimeValue } from "../event/eventClock"
import { DAY_LENGTH } from "../utils/diagramCalc"
import { deleteEvent, refreshEventData, writeClock, writeClockMode } from "../event/eventStore"

const SHIFTS = [[-300, "−5分"], [-60, "−1分"], [60, "＋1分"], [300, "＋5分"]]

// 開始予定までの残り。1分ごとに数え直す
function useMinutesUntil(at) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!at) return undefined
    const timer = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(timer)
  }, [at])
  return at ? Math.ceil((at - now) / 60000) : null
}

function statusText(meta, clock, sec, minutes) {
  if (clock.state === "ended") return "本日の運転は終了しました"
  if (clock.state === "running") {
    if (sec === null) return "運転中"
    if (sec < meta.diaStart) return `ダイヤの開始まで あと${formatSpan(meta.diaStart - sec)}`
    return sec > meta.diaEnd ? "ダイヤの終了時刻を過ぎています" : `終了まで あと${formatSpan(meta.diaEnd - sec)}`
  }
  if (minutes === null) return "運転開始前"
  return minutes > 0 ? `運転開始予定まで あと${formatSpan(minutes * 60)}` : "まもなく運転開始"
}

function EventHome() {
  const navigate = useNavigate()
  const { eventId, meta, clock, offset, isOwner, canControl } = useEvent()
  const sec = useDiaSec()
  const minutes = useMinutesUntil(clock?.state === "ready" ? meta?.plannedAt : null)
  const [target, setTarget] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const { user } = useAuthUser()
  const { data } = useShare()
  const people = useEventPeople(eventId, user?.uid || "", canControl)
  // 行路のないダイヤでは、運用ごとに担当を決める
  const unitWord = data?.rostersByUnit ? "運用" : "行路"
  const rosters = useMemo(() => eventRosters(data?.crewRosters, data?.trains), [data])

  // お知らせから来たとき（#crew・#join）は、その欄まで動かす
  const { hash, key: visit } = useLocation()
  const ready = Boolean(meta && clock) && people.mine !== undefined
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" })
  }, [ready, hash, visit])

  if (!meta || !clock) return <div className="ax-empty">読み込み中…</div>

  const real = isRealClock(meta)
  const url = `${window.location.origin}${eventPath(eventId)}`
  const run = async (action, done = "") => {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      await action()
      setMessage(done)
    } catch (err) {
      console.error("Event update error:", err)
      setError(`変更できませんでした: ${err.message}`)
    } finally {
      setBusy(false)
    }
  }
  // 押した時点のダイヤ時刻（画面の秒ではなく、計算し直した値を使う）
  const current = () => diaSecAt(clock, Date.now() + offset, meta)
  const setState = state => run(() => writeClock(eventId, state, current()))
  const shift = amount => run(() => writeClock(eventId, clock.state, current() + amount), `全員の時計を${amount > 0 ? "進め" : "戻し"}ました`)
  const jump = event => {
    event.preventDefault()
    let next = daySec(target)
    if (next < 0) return
    // 4:00 をまたぐ運転会では、今の時刻に近いほうの日として扱う
    if (Math.abs(next + DAY_LENGTH - current()) < Math.abs(next - current())) next += DAY_LENGTH
    run(() => writeClock(eventId, clock.state, next), `全員の時計を ${formatDia(next)} に合わせました`)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setMessage("URLをコピーしました")
    } catch {
      window.prompt("運転会のURL", url)
    }
  }
  const refresh = () => {
    if (window.confirm("元のダイヤの今の内容を、この運転会に取り込み直しますか？\n開いている全員の画面が新しいダイヤに変わります。")) {
      run(() => refreshEventData(eventId, meta), "ダイヤを取り込み直しました")
    }
  }
  const remove = () => {
    if (!window.confirm(`「${meta.title}」を削除しますか？\nURLは開けなくなり、元に戻せません。元のダイヤは残ります。`)) return
    run(async () => {
      await deleteEvent(meta.ownerUid, eventId)
      navigate("/events", { replace: true })
    })
  }

  return (
    <div>
      <PageHead
        title={meta.title}
        description={`${formatPlanned(meta.plannedAt)} / ${meta.datasetName}`}
        actions={(
          <>
            {canControl && <Link className="ax-btn primary" to={eventPath(eventId, "/dispatch")}>指令画面を開く</Link>}
            <button type="button" className="ax-btn" onClick={copy}><Icon name="share" size={16} />URLをコピー</button>
          </>
        )}
      />
      {error && <p className="event-error" role="alert">{error}</p>}

      <section className="ax-card event-card">
        <div className="ax-card-body event-now">
          <time className="event-now-clock">{formatDia(sec ?? NaN)}</time>
          <div className="event-now-text">
            <p>{statusText(meta, clock, sec, minutes)}</p>
            <p>ダイヤ {formatDia(meta.diaStart, false)}〜{formatDia(meta.diaEnd, false)}（{formatSpan(meta.diaEnd - meta.diaStart)}）</p>
          </div>
        </div>
      </section>

      <JoinCard key={eventId} people={people} rosters={rosters} unitWord={unitWord} />

      {canControl && <CrewPanel unitWord={unitWord} people={people} rosters={rosters} />}

      {canControl && (
        <section className="ax-card event-card">
          <div className="ax-card-head"><h2>時計の操作</h2><span className="sub">参加者全員に反映されます</span></div>
          <div className="ax-card-body event-control">
            <div className="event-row">
              {clock.state === "ready" && (
                <button type="button" className="ax-btn primary event-start" disabled={busy} onClick={() => setState("running")}>運転開始</button>
              )}
              {clock.state === "running" && (
                <button
                  type="button"
                  className="ax-btn event-danger"
                  disabled={busy}
                  onClick={() => { if (window.confirm(`運転会を終了しますか？\n${real ? "" : "全員の時計が止まり、"}発車標は終了の表示になります。`)) setState("ended") }}
                >
                  運転会を終了
                </button>
              )}
              {clock.state === "ended" && (
                <button type="button" className="ax-btn" disabled={busy} onClick={() => setState("running")}>終了を取り消して続ける</button>
              )}
            </div>
            {isOwner && clock.state === "ready" && (
              <ClockModeField
                value={real ? "real" : "dia"}
                disabled={busy}
                onChange={mode => run(() => writeClockMode(eventId, mode), "時計の種類を変えました")}
              />
            )}
            {real && clock.state !== "ended" && (
              <p className="event-hint">今の日本時間で動くので、時刻の変更はできません。</p>
            )}
            {!real && clock.state !== "ended" && (
              <>
                <div className="event-row">
                  <span className="event-row-label">進める・戻す</span>
                  {SHIFTS.map(([amount, label]) => (
                    <button type="button" className="ax-btn" key={amount} disabled={busy} onClick={() => shift(amount)}>{label}</button>
                  ))}
                </div>
                <form className="event-row" onSubmit={jump}>
                  <label className="event-row-label" htmlFor="event-target">時刻を指定</label>
                  <span className="event-time">
                    <input id="event-target" type="time" step="1" required value={target} onChange={event => setTarget(event.target.value)} />
                    <button type="submit" className="ax-btn" disabled={busy || !target}>合わせる</button>
                  </span>
                  <button type="button" className="ax-btn ghost" onClick={() => setTarget(toTimeValue(meta.diaStart))}>開始時刻を入れる</button>
                </form>
              </>
            )}
            <p className="event-hint" role="status">{message}</p>
          </div>
        </section>
      )}

      <section className="ax-card event-card">
        <div className="ax-card-head"><h2>ダイヤを見る</h2></div>
        <div className="ax-card-body event-links">
          <Link className="ax-btn" to={eventPath(eventId, "/tid")}><Icon name="route" size={16} />TID（列車の位置）</Link>
          {SHARE_NAV_ITEMS.filter(item => item.path).map(item => (
            <Link key={item.path} className="ax-btn" to={eventPath(eventId, item.path)}><Icon name={item.icon} size={16} />{item.label}</Link>
          ))}
        </div>
      </section>

      {isOwner && (
        <section className="ax-card event-card">
          <div className="ax-card-head"><h2>運転会の管理</h2></div>
          <div className="ax-card-body event-control">
            <p className="event-hint">この運転会は、作ったときのダイヤの写しで動きます。元のダイヤや行路を直したときは取り込み直してください。{unitWord === "運用" && "このダイヤには行路がないので、運用ごとに担当を決めます。行路を作って取り込み直すと、行路ごとに変わります。"}</p>
            <div className="event-row">
              <button type="button" className="ax-btn" disabled={busy} onClick={refresh}>ダイヤを取り込み直す</button>
              <button type="button" className="ax-btn event-danger" disabled={busy} onClick={remove}>運転会を削除</button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

export default EventHome
