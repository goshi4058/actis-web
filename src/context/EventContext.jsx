import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { onValue, ref } from "firebase/database"
import { database } from "../firebase/config"
import { useAuthUser } from "../components/shell/useAuthUser.js"
import { diaSecAt, isRealClock } from "../event/eventClock"
import { eventIdOf, useShare } from "./ShareContext"

// 運転会（/event/:eventId 以下）を見ているあいだの、開催の内容と共通の時計。
// ダイヤの中身は ShareContext が sessionData/{eventId} から読む（共有ダイヤと同じ扱い）
const NO_LIVE = { delays: {}, changes: {}, marks: {} }
const EMPTY = { id: "", meta: null, clock: null, dispatcher: false, live: NO_LIVE }
const EventContext = createContext({ eventId: "", meta: null, clock: null, live: NO_LIVE, offset: 0, isOwner: false, isDispatcher: false, canControl: false })

export function EventProvider({ children }) {
  const { shareId, reload } = useShare()
  const eventId = eventIdOf(shareId)
  const { user } = useAuthUser()
  const uid = user?.uid || ""
  const [state, setState] = useState(EMPTY)
  const [offset, setOffset] = useState(0)
  const dataAt = useRef({ id: "", at: null })

  useEffect(() => {
    if (!eventId) return undefined
    const patch = value => setState(current => ({ ...(current.id === eventId ? current : EMPTY), id: eventId, ...value }))
    const onError = error => console.error("ACTIS: 運転会を読み込めませんでした", error)
    const stops = [
      onValue(ref(database, `sessions/${eventId}/meta`), snapshot => patch({ meta: snapshot.val() }), onError),
      onValue(ref(database, `sessions/${eventId}/clock`), snapshot => patch({ clock: snapshot.val() }), onError),
      // 遅れと運休（発車標にも出すので、見学者も読める）
      onValue(ref(database, `sessions/${eventId}/live`), snapshot => patch({ live: { ...NO_LIVE, ...snapshot.val() } }), onError),
      // 端末の時計のずれ（ミリ秒）
      onValue(ref(database, ".info/serverTimeOffset"), snapshot => setOffset(Number(snapshot.val()) || 0)),
    ]
    return () => stops.forEach(stop => stop())
  }, [eventId])

  useEffect(() => {
    if (!eventId || !uid) return undefined
    const patch = dispatcher => setState(current => ({ ...(current.id === eventId ? current : EMPTY), id: eventId, dispatcher }))
    const stop = onValue(
      ref(database, `sessions/${eventId}/dispatchers/${uid}`),
      snapshot => patch(snapshot.val() === true),
      () => patch(false)
    )
    return () => {
      stop()
      patch(false)
    }
  }, [eventId, uid])

  // 主催者がダイヤを取り込み直したら、開いたままの画面も新しいダイヤにする
  const nextDataAt = state.id === eventId ? state.meta?.dataAt : null
  useEffect(() => {
    if (!eventId || !nextDataAt) return
    const known = dataAt.current
    dataAt.current = { id: eventId, at: nextDataAt }
    if (known.id === eventId && known.at !== nextDataAt) reload()
  }, [eventId, nextDataAt, reload])

  const value = useMemo(() => {
    const current = state.id === eventId ? state : EMPTY
    const isOwner = Boolean(uid) && current.meta?.ownerUid === uid
    return {
      eventId,
      meta: current.meta,
      clock: current.clock,
      live: current.live,
      offset,
      isOwner,
      isDispatcher: current.dispatcher,
      canControl: isOwner || current.dispatcher,
    }
  }, [eventId, state, offset, uid])

  return <EventContext.Provider value={value}>{children}</EventContext.Provider>
}

export function useEvent() {
  return useContext(EventContext)
}

// 今のダイヤ時刻（秒、整数）。運転会でない・まだ読めていないときは null
// 乗務員の小窓は別のウィンドウなので、そのウィンドウのタイマーで動かす（元のタブが裏に回ると、ブラウザが遅くするため）
export function useDiaSec(timerWindow = window) {
  const { meta, clock, offset } = useEvent()
  const [sec, setSec] = useState(null)

  useEffect(() => {
    const tick = () => {
      const value = diaSecAt(clock, Date.now() + offset, meta)
      setSec(value === null ? null : Math.floor(value))
    }
    tick()
    // 現実の時刻は、開始前や終了後も進む
    if (clock?.state !== "running" && !(clock && isRealClock(meta))) return undefined
    // 秒の変わり目に遅れないよう細かく見る（値が同じなら描き直されない）
    const timer = timerWindow.setInterval(tick, 200)
    return () => timerWindow.clearInterval(timer)
  }, [clock, meta, offset, timerWindow])

  return sec
}
