import { useEffect, useState } from "react"
import { onValue, ref } from "firebase/database"
import { database } from "../firebase/config"

const EMPTY = { key: "", mine: undefined, assignments: {}, applications: {}, dispatchers: {} }

// 運転会の参加者まわりのデータ。読めるものだけを購読する
// - mine: 自分の申請（undefined は読み込み中、null は申請なし）
// - assignments: 行路の担当（申請した人・主催者・指令）
// - applications・dispatchers: 全員分（主催者・指令）
export function useEventPeople(eventId, uid, canControl) {
  const key = `${eventId}/${uid}`
  const [state, setState] = useState(EMPTY)
  const current = state.key === key ? state : EMPTY
  const joined = Boolean(current.mine) && !current.mine.withdrawn

  useEffect(() => {
    if (!eventId || !uid) return undefined
    const patch = value => setState(old => ({ ...(old.key === key ? old : EMPTY), key, ...value }))
    return onValue(ref(database, `sessions/${eventId}/applications/${uid}`), snapshot => patch({ mine: snapshot.val() }), () => patch({ mine: null }))
  }, [eventId, uid, key])

  const canReadCrew = joined || canControl
  useEffect(() => {
    if (!eventId || !uid || !canReadCrew) return undefined
    const patch = value => setState(old => ({ ...(old.key === key ? old : EMPTY), key, ...value }))
    const stop = onValue(ref(database, `sessions/${eventId}/assignments`), snapshot => patch({ assignments: snapshot.val() || {} }), () => {})
    return () => {
      stop()
      patch({ assignments: {} })
    }
  }, [eventId, uid, key, canReadCrew])

  useEffect(() => {
    if (!eventId || !uid || !canControl) return undefined
    const patch = value => setState(old => ({ ...(old.key === key ? old : EMPTY), key, ...value }))
    const stops = ["applications", "dispatchers"].map(name => onValue(
      ref(database, `sessions/${eventId}/${name}`),
      snapshot => patch({ [name]: snapshot.val() || {} }),
      () => {}
    ))
    return () => {
      stops.forEach(stop => stop())
      patch({ applications: {}, dispatchers: {} })
    }
  }, [eventId, uid, key, canControl])

  return { ...current, joined }
}
