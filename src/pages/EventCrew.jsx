import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { Link } from "react-router-dom"
import { eventPath } from "../context/ShareContext"
import { chime, startAlarm, stopAlarm, unlockSound } from "../event/alarmSound"
import { useEventRun } from "../event/useDesk"
import { isNoticeFor } from "../event/runState"
import { rememberReturnPath } from "../utils/returnPath"
import CrewView from "../components/event/CrewView.jsx"
import { useDarkView } from "../components/event/useDarkView"
import { canPin, useMiniWindow } from "../components/event/useMiniWindow"
import "../components/event/crew.css"

// 画面が消えないようにする（使えない端末では何もしない）
function useWakeLock(on) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return undefined
    let lock = null
    let stopped = false
    const request = async () => {
      if (document.visibilityState !== "visible") return
      try {
        lock = await navigator.wakeLock.request("screen")
        if (stopped) lock.release()
      } catch { /* 省電力モードなど */ }
    }
    request()
    document.addEventListener("visibilitychange", request)
    return () => {
      stopped = true
      document.removeEventListener("visibilitychange", request)
      lock?.release().catch(() => {})
    }
  }, [on])
}

// 防護無線の警報音と、通告のチャイム
function useCrewSound({ desk, uid, rosterIds, on }) {
  const [muted, setMuted] = useState(() => new Set())
  const ringing = on && desk.alarms.some(item => !item.cleared && !desk.stops[item.id]?.[uid] && !muted.has(item.id))
  useEffect(() => {
    if (ringing) startAlarm()
    else stopAlarm()
    return stopAlarm
  }, [ringing])

  const key = rosterIds.join(",")
  const unread = desk.notices.filter(notice => isNoticeFor(notice, key.split(",")) && !desk.acks[notice.id]?.[uid])
  const last = unread.reduce((max, notice) => Math.max(max, notice.at || 0, notice.remindedAt || 0), 0)
  useEffect(() => { if (on && last) chime() }, [on, last])
  return { muted, mute: id => setMuted(current => new Set(current).add(id)) }
}

function EventCrew() {
  const run = useEventRun()
  const { eventId, meta, user, uid, mine, desk } = run
  const [dark, toggleDark] = useDarkView()
  const [started, setStarted] = useState(false)
  const [error, setError] = useState("")
  const legs = useMemo(() => mine.flatMap(duty => duty.legs).sort((a, b) => a.line[0].dep - b.line[0].dep), [mine])
  const { muted, mute } = useCrewSound({ desk, uid, rosterIds: mine.map(duty => duty.rosterId), on: started })
  const { mini, open, close } = useMiniWindow({ width: 320, height: 420, title: `乗務員 ${meta?.title || ""}` })
  useWakeLock(started)

  const openMini = async () => {
    setError("")
    try {
      await open()
    } catch (err) {
      setError(err.message)
    }
  }

  if (!user || !mine.length) {
    return (
      <div className={`crew-gate ${dark ? "is-dark" : ""}`}>
        <h1>乗務員画面</h1>
        {!user ? (
          <>
            <p>担当の列車を見るには、ログインが必要です。</p>
            <Link className="crew-big" to="/login" onClick={() => rememberReturnPath(eventPath(eventId, "/crew"))}>ログイン</Link>
          </>
        ) : <p>{run.people.mine === undefined || !run.member ? "担当の列車がありません。運転会のページから参加を申請してください。" : "まだ担当が決まっていません。決まるとここに出ます。"}</p>}
        <Link className="crew-plain" to={eventPath(eventId)}>運転会のページへ</Link>
      </div>
    )
  }

  if (!started) {
    return (
      <div className={`crew-gate ${dark ? "is-dark" : ""}`}>
        <h1>{meta?.title}</h1>
        <p><b>{mine.map(duty => duty.rosterName).join("・")}</b> / {legs.length}本</p>
        <p>防護無線を受けると警報音が鳴ります。音量を確かめてください。</p>
        <button type="button" className="crew-big" onClick={() => { unlockSound(); chime(); setStarted(true) }}>乗務を始める</button>
        <Link className="crew-plain" to={eventPath(eventId)}>運転会のページへ</Link>
      </div>
    )
  }

  const view = { dark, run, legs, muted, onMute: mute }
  return (
    <div className={`crew-page ${dark ? "is-dark" : ""}`}>
      <CrewView {...view}>
        <footer className="crew-foot">
          <button type="button" onClick={mini ? close : openMini}>{mini ? "小窓を閉じる" : canPin() ? "最前面の小窓を開く" : "小窓を開く"}</button>
          <button type="button" onClick={toggleDark}>{dark ? "白い画面" : "暗い画面"}</button>
          <Link to={eventPath(eventId)}>運転会へ</Link>
        </footer>
        {error && <p className="crew-error" role="alert">{error}</p>}
      </CrewView>
      {mini && createPortal(<CrewView {...view} compact timerWindow={mini} />, mini.document.body)}
    </div>
  )
}

export default EventCrew
