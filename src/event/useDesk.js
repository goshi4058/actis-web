import { useEffect, useMemo, useState } from "react"
import { onValue, ref } from "firebase/database"
import { database } from "../firebase/config"
import { useShare } from "../context/ShareContext"
import { useEvent } from "../context/EventContext"
import { useAuthUser } from "../components/shell/useAuthUser.js"
import { useEventPeople } from "./useEventPeople"
import { crewLegs, delaysOf, sortedEntries } from "./runState"

const EMPTY = { id: "", data: null }
const NO_DELAYS = new Map()

/** 通告・報告・防護無線（参加者だけが読める）。data は読み込み中なら null */
export function useDeskData(eventId, enabled) {
  const [state, setState] = useState(EMPTY)
  useEffect(() => {
    if (!eventId || !enabled) return undefined
    return onValue(ref(database, `sessions/${eventId}/desk`), snapshot => setState({ id: eventId, data: snapshot.val() || {} }), error => {
      console.error("ACTIS: 通告を読み込めませんでした", error)
      setState(EMPTY)
    })
  }, [eventId, enabled])
  const data = enabled && state.id === eventId ? state.data : null
  return useMemo(() => ({
    ready: Boolean(data),
    notices: sortedEntries(data?.notices),
    reports: sortedEntries(data?.reports),
    alarms: sortedEntries(data?.alarms),
    acks: data?.acks || {},
    stops: data?.stops || {},
  }), [data])
}

/** 列車ごとの遅れ（Map）。運転会でなければ空 */
export function useDelays(trains) {
  const { eventId, meta, live } = useEvent()
  return useMemo(() => (eventId ? delaysOf(trains, live.delays, live.changes, meta, live.marks) : NO_DELAYS), [eventId, trains, live, meta])
}

/** 運転会の当日の画面（乗務員・指令）で使うものをまとめて */
export function useEventRun() {
  const event = useEvent()
  const { user } = useAuthUser()
  const { data } = useShare()
  const uid = user?.uid || ""
  const people = useEventPeople(event.eventId, uid, event.canControl)
  const member = people.joined || event.canControl
  const desk = useDeskData(event.eventId, Boolean(uid) && member)
  const trains = useMemo(() => Object.entries(data?.trains || {}).map(([id, train]) => ({ id, ...train })), [data])
  const delays = useDelays(trains)
  const { meta } = event
  // 行路ごとの担当者と列車
  const duties = useMemo(() => Object.entries(data?.crewRosters || {}).map(([id, roster]) => ({
    rosterId: id,
    rosterName: String(roster?.name || "名称未設定"),
    uid: people.assignments[id]?.uid || "",
    name: people.assignments[id]?.name || "",
    legs: crewLegs(roster, data?.trains, meta),
  })).sort((a, b) => a.rosterName.localeCompare(b.rosterName, "ja", { numeric: true })), [data, people.assignments, meta])
  const mine = useMemo(() => duties.filter(duty => uid && duty.uid === uid), [duties, uid])
  const name = people.mine?.name || (event.isOwner ? "主催者" : "指令")
  const unitWord = data?.rostersByUnit ? "運用" : "行路"
  return { ...event, unitWord, user, uid, name, people, member, desk, trains, delays, duties, mine }
}
