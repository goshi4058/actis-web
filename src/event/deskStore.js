import { push, ref, serverTimestamp, set, update } from "firebase/database"
import { database } from "../firebase/config"

// 当日のやり取りの保存先
// - sessions/{id}/live/delays/{列車のキー}  遅れ { sec, uid, name, rosterId?, at, diaSec }。だれでも読める（発車標に出す）
// - sessions/{id}/live/marks/{列車のキー}   最後の到着・出発の報告 { stop, station, kind, uid, name, rosterId?, at, diaSec }。だれでも読める
// - sessions/{id}/live/changes/{列車のキー} 運休など { cancelled, reason?, at, diaSec }。だれでも読める。主催者と指令が書く
// - sessions/{id}/desk/notices/{id}  通告 { no, type, title?（自由に書くとき）, body, to?: { 行路ID: true }, uid, name, at, diaSec }
// - sessions/{id}/desk/acks/{通告ID}/{uid}  受領 { name, at, diaSec }
// - sessions/{id}/desk/reports/{id}  報告の記録 { type, text, trainNo?, rosterId?, uid, name, at, diaSec, done? }
// - sessions/{id}/desk/alarms/{id}   防護無線 { trainNo?, place, rosterId?, uid, name, at, diaSec, cleared?: { name, at, diaSec } }
// - sessions/{id}/desk/stops/{防護無線ID}/{uid}  停止の確認 { name, by, at, diaSec }（by は押した人。指令が代わりに押せる）
// desk は参加者（申請した人・主催者・指令）だけが読める
const base = eventId => `sessions/${eventId}`
const newId = path => push(ref(database, path)).key
const stamp = (who, diaSec) => ({ uid: who.uid, name: who.name, at: serverTimestamp(), diaSec: Math.round(diaSec) })
const clean = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ""))

// who = { uid, name, rosterId? }
export function reportDelay({ eventId, who, train, trainKey, sec, diaSec }) {
  const minutes = Math.round(sec / 60)
  return update(ref(database), {
    [`${base(eventId)}/live/delays/${trainKey}`]: clean({ sec, rosterId: who.rosterId, ...stamp(who, diaSec) }),
    [`${base(eventId)}/desk/reports/${newId(`${base(eventId)}/desk/reports`)}`]: clean({
      type: "delay", trainNo: String(train.trainNo), rosterId: who.rosterId,
      text: minutes > 0 ? `${train.trainNo} が${minutes}分遅れ` : `${train.trainNo} は定時`,
      ...stamp(who, diaSec),
    }),
  })
}

// 到着・出発の報告。押した時刻から計算した遅れ（delay、秒）も一緒に直す
export function reportMark({ eventId, who, train, trainKey, stop, kind, delay, diaSec }) {
  const word = kind === "arr" ? "到着" : "出発", minutes = Math.floor(delay / 60)
  return update(ref(database), {
    [`${base(eventId)}/live/marks/${trainKey}`]: clean({ stop: stop.index, station: stop.name, kind, rosterId: who.rosterId, ...stamp(who, diaSec) }),
    [`${base(eventId)}/live/delays/${trainKey}`]: clean({ sec: Math.round(delay), rosterId: who.rosterId, ...stamp(who, diaSec) }),
    [`${base(eventId)}/desk/reports/${newId(`${base(eventId)}/desk/reports`)}`]: clean({
      type: kind, trainNo: String(train.trainNo), rosterId: who.rosterId, done: true,
      text: `${train.trainNo} ${stop.name} ${word}（${minutes > 0 ? `${minutes}分遅れ` : "定時"}）`,
      ...stamp(who, diaSec),
    }),
  })
}

export function setReportDone(eventId, reportId) {
  return set(ref(database, `${base(eventId)}/desk/reports/${reportId}/done`), true)
}

// 運休にする・戻す（主催者と指令）
export function setCancelled({ eventId, who, train, trainKey, on, diaSec }) {
  return update(ref(database), {
    [`${base(eventId)}/live/changes/${trainKey}`]: on ? { cancelled: true, at: serverTimestamp(), diaSec: Math.round(diaSec) } : null,
    [`${base(eventId)}/desk/reports/${newId(`${base(eventId)}/desk/reports`)}`]: {
      type: "change", trainNo: String(train.trainNo), text: on ? `${train.trainNo} を運休に` : `${train.trainNo} の運休を取り消し`, done: true, ...stamp(who, diaSec),
    },
  })
}

export async function sendNotice({ eventId, who, no, type, title, body, to, diaSec }) {
  const id = newId(`${base(eventId)}/desk/notices`)
  await set(ref(database, `${base(eventId)}/desk/notices/${id}`), clean({ no, type, title, body, to, ...stamp(who, diaSec) }))
  return id
}

// 未受領の人にもう一度知らせる（乗務員の画面で音が鳴り直す）
export function remindNotice(eventId, noticeId) {
  return set(ref(database, `${base(eventId)}/desk/notices/${noticeId}/remindedAt`), serverTimestamp())
}

export function ackNotice({ eventId, who, noticeId, diaSec }) {
  return set(ref(database, `${base(eventId)}/desk/acks/${noticeId}/${who.uid}`), { name: who.name, at: serverTimestamp(), diaSec: Math.round(diaSec) })
}

// 防護無線を発報する。発報した人は止まっているので、停止の確認も一緒に入れる
export function raiseAlarm({ eventId, who, trainNo, place, diaSec, stopped = true }) {
  const id = newId(`${base(eventId)}/desk/alarms`)
  return update(ref(database), {
    [`${base(eventId)}/desk/alarms/${id}`]: clean({ trainNo, place, rosterId: who.rosterId, ...stamp(who, diaSec) }),
    ...(stopped ? { [`${base(eventId)}/desk/stops/${id}/${who.uid}`]: { name: who.name, by: who.uid, at: serverTimestamp(), diaSec: Math.round(diaSec) } } : {}),
  })
}

export function confirmStop({ eventId, alarmId, uid, name, by, diaSec }) {
  return set(ref(database, `${base(eventId)}/desk/stops/${alarmId}/${uid}`), { name, by, at: serverTimestamp(), diaSec: Math.round(diaSec) })
}

// 解除。同時に運転再開の通告を全員へ送る
export function clearAlarms({ eventId, who, alarmIds, notice, diaSec }) {
  const noticeId = newId(`${base(eventId)}/desk/notices`)
  return update(ref(database), {
    ...Object.fromEntries(alarmIds.map(id => [`${base(eventId)}/desk/alarms/${id}/cleared`, { name: who.name, at: serverTimestamp(), diaSec: Math.round(diaSec) }])),
    ...(notice ? { [`${base(eventId)}/desk/notices/${noticeId}`]: { ...notice, ...stamp(who, diaSec) } } : {}),
  })
}
