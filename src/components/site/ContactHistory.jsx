import { useEffect, useState } from "react"
import { push, ref, serverTimestamp, update } from "firebase/database"
import { database } from "../../firebase/config"
import Icon from "../shell/Icon.jsx"
import {
  CONTACT_PATH,
  REPLY_MAX,
  contactCategoryLabel,
  contactUserState,
  formatContactDate,
  replyList,
} from "../../utils/contact.js"

function Thread({ item, open, onToggle }) {
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const replies = replyList(item)
  const state = contactUserState(item)
  const trimmed = body.trim()

  // 開いたら既読にする（返信のポップアップも消える）
  useEffect(() => {
    if (!open || !item.unread) return
    update(ref(database, `${CONTACT_PATH}/${item.id}`), { unread: null }).catch(err => {
      console.error("Contact mark read error:", err)
    })
  }, [open, item.id, item.unread])

  const send = async () => {
    if (!trimmed || body.length > REPLY_MAX || sending) return
    try {
      setSending(true)
      setError("")
      const key = push(ref(database, `${CONTACT_PATH}/${item.id}/replies`)).key
      await update(ref(database), {
        [`${CONTACT_PATH}/${item.id}/replies/${key}`]: { body: trimmed, by: "user", createdAt: serverTimestamp() },
        [`${CONTACT_PATH}/${item.id}/status`]: "open",
        [`${CONTACT_PATH}/${item.id}/handledAt`]: null,
      })
      setBody("")
    } catch (err) {
      console.error("Contact follow-up error:", err)
      setError("送信できませんでした。時間をおいてもう一度試してください。")
    } finally {
      setSending(false)
    }
  }

  const preview = (replies[replies.length - 1]?.body || item.message || "").replace(/\s+/g, " ")

  return (
    <li className={`lp-card st-thread ${open ? "open" : ""} ${item.unread ? "unread" : ""}`} id={`m-${item.id}`}>
      <button type="button" className="st-thread-head" onClick={onToggle} aria-expanded={open}>
        <span className="st-thread-top">
          <span className={`st-chip state-${state.key}`}>{state.label}</span>
          <span className="st-thread-cat">{contactCategoryLabel(item.category)}</span>
          <span className="st-thread-date">{formatContactDate(item.createdAt)}</span>
          {item.unread && <span className="st-thread-dot">新しい返信</span>}
        </span>
        <span className="st-thread-preview">{preview}</span>
        <Icon name="chevDown" size={18} className="st-thread-chev" />
      </button>

      {open && (
        <div className="st-thread-body">
          <ol className="st-bubbles">
            <li className="st-bubble mine">
              <span>あなた・{formatContactDate(item.createdAt)}</span>
              <p>{item.message}</p>
            </li>
            {replies.map(reply => (
              <li className={`st-bubble ${reply.by === "admin" ? "staff" : "mine"}`} key={reply.id}>
                <span>{reply.by === "admin" ? "ACTIS 運営" : "あなた"}・{formatContactDate(reply.createdAt)}</span>
                <p>{reply.body}</p>
              </li>
            ))}
          </ol>
          {replies.length === 0 && (
            <p className="st-note">運営からの返信はまだありません。返信が届くと、サイト内でお知らせします。</p>
          )}

          <div className="st-followup">
            <textarea
              value={body}
              onChange={event => setBody(event.target.value)}
              rows={3}
              placeholder={state.key === "done" ? "対応済みのお問い合わせです。続けて送ると、もう一度確認します。" : "このお問い合わせに追加で送る"}
            />
            {error && <p className="st-alert" role="alert">{error}</p>}
            <div className="st-followup-foot">
              <span className={`st-count ${body.length > REPLY_MAX ? "over" : ""}`}>{body.length} / {REPLY_MAX}</span>
              <button type="button" className="lp-btn primary sm" onClick={send} disabled={!trimmed || body.length > REPLY_MAX || sending}>
                {sending ? "送信中..." : "送信する"}
              </button>
            </div>
          </div>
        </div>
      )}
    </li>
  )
}

// お問い合わせページ: 自分が送ったお問い合わせと、運営からの返信
export default function ContactHistory({ items, loaded, error, initialOpenId = "" }) {
  const [openId, setOpenId] = useState(initialOpenId)

  useEffect(() => {
    if (!initialOpenId) return
    setOpenId(initialOpenId)
    const timer = setTimeout(() => {
      document.getElementById(`m-${initialOpenId}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
    }, 50)
    return () => clearTimeout(timer)
  }, [initialOpenId])

  if (!loaded) return <p className="st-note">読み込み中...</p>
  if (error) return <p className="st-alert">{error}</p>
  if (items.length === 0) {
    return (
      <div className="lp-card st-empty">
        <p>まだお問い合わせはありません。</p>
        <p className="st-note">サインインした状態で送ったお問い合わせが、ここに表示されます。</p>
      </div>
    )
  }

  return (
    <ol className="st-threads">
      {items.map(item => (
        <Thread
          key={item.id}
          item={item}
          open={openId === item.id}
          onToggle={() => setOpenId(current => (current === item.id ? "" : item.id))}
        />
      ))}
    </ol>
  )
}
