import { useCallback, useEffect, useState } from "react"
import { get, push, ref, remove, serverTimestamp, update } from "firebase/database"
import { database } from "../../firebase/config"
import {
  CONTACT_PATH,
  REPLY_MAX,
  contactCategoryLabel,
  formatContactDate,
  lastReply,
  replyList,
} from "../../utils/contact.js"

function mailtoLink(item, body) {
  const subject = "ACTIS お問い合わせへの返信"
  const quoted = String(item.message || "").split("\n").map(line => `> ${line}`).join("\n")
  const text = `${body}\n\n――――――――――\nお問い合わせ内容（${formatContactDate(item.createdAt)}）\n${quoted}\n\nACTIS 運営（goshi4058）\nhttps://actis-web.pages.dev/`
  return `mailto:${item.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`
}

function ReplyBox({ item, busy, onSend }) {
  const [body, setBody] = useState("")
  const [markDone, setMarkDone] = useState(true)
  const inSite = Boolean(item.uid)
  const trimmed = body.trim()
  const canSend = trimmed.length > 0 && body.length <= REPLY_MAX && !busy

  const send = async () => {
    if (!canSend) return
    const ok = await onSend(item, trimmed, markDone)
    if (ok) setBody("")
  }

  return (
    <div className="admin-reply">
      <textarea
        value={body}
        onChange={event => setBody(event.target.value)}
        placeholder={inSite ? "返信を書く（相手のサイト上に表示され、ポップアップで通知されます）" : "返信を書く（保存したあと、メールアプリが開きます）"}
        rows={4}
      />
      <div className="admin-reply-foot">
        <label>
          <input type="checkbox" checked={markDone} onChange={event => setMarkDone(event.target.checked)} />
          返信と一緒に対応済みにする
        </label>
        <span className={body.length > REPLY_MAX ? "over" : ""}>{body.length} / {REPLY_MAX}</span>
        <button type="button" onClick={send} disabled={!canSend}>
          {inSite ? "サイトで返信する" : "保存してメールで返信"}
        </button>
      </div>
      {!inSite && (
        <p className="admin-reply-note">
          サインインなしのお問い合わせです。サイト上には届かないので、メールで送ってください（返信内容はここにも記録されます）。
        </p>
      )}
    </div>
  )
}

// 管理センター: お問い合わせフォームで届いた内容（管理者だけが全件読める）
export default function ContactInbox({ users = [] }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [filter, setFilter] = useState("open")
  const [busy, setBusy] = useState("")

  const load = useCallback(async () => {
    try {
      setLoading(true)
      setError("")
      const snapshot = await get(ref(database, CONTACT_PATH))
      const value = snapshot.exists() ? snapshot.val() : {}
      const list = Object.entries(value || {})
        .map(([id, data]) => ({ id, ...(data || {}) }))
        .sort((a, b) => {
          const at = Number(lastReply(a)?.createdAt || a.createdAt || 0)
          const bt = Number(lastReply(b)?.createdAt || b.createdAt || 0)
          return bt - at
        })
      setItems(list)
    } catch (err) {
      console.error("Contact inbox load error:", err)
      setError("お問い合わせを読み込めませんでした。Firebase のルール（contactMessages）が反映されているか確認してください。")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const patchLocal = (id, patch) => {
    setItems(current => current.map(entry => (entry.id === id ? { ...entry, ...patch } : entry)))
  }

  const setStatus = async (item, status) => {
    try {
      setBusy(item.id)
      const patch = status === "done"
        ? { status: "done", handledAt: Date.now() }
        : { status: "open", handledAt: null }
      await update(ref(database, `${CONTACT_PATH}/${item.id}`), patch)
      patchLocal(item.id, patch)
    } catch (err) {
      setError(`更新できませんでした: ${err.message}`)
    } finally {
      setBusy("")
    }
  }

  const sendReply = async (item, body, markDone) => {
    try {
      setBusy(item.id)
      setError("")
      const replyRef = push(ref(database, `${CONTACT_PATH}/${item.id}/replies`))
      const updates = {
        [`replies/${replyRef.key}`]: { body, by: "admin", createdAt: serverTimestamp() },
      }
      if (item.uid) updates.unread = true
      if (markDone) {
        updates.status = "done"
        updates.handledAt = Date.now()
      }
      await update(ref(database, `${CONTACT_PATH}/${item.id}`), updates)
      patchLocal(item.id, {
        replies: { ...(item.replies || {}), [replyRef.key]: { body, by: "admin", createdAt: Date.now() } },
        ...(item.uid ? { unread: true } : {}),
        ...(markDone ? { status: "done", handledAt: Date.now() } : {}),
      })
      if (!item.uid && item.email) {
        window.location.href = mailtoLink(item, body)
      }
      return true
    } catch (err) {
      setError(`返信できませんでした: ${err.message}`)
      return false
    } finally {
      setBusy("")
    }
  }

  const removeItem = async item => {
    if (!window.confirm("このお問い合わせを削除しますか？\n\nやりとりもすべて消え、相手の画面からも見えなくなります。元に戻せません。")) return
    try {
      setBusy(item.id)
      await remove(ref(database, `${CONTACT_PATH}/${item.id}`))
      setItems(current => current.filter(entry => entry.id !== item.id))
    } catch (err) {
      setError(`削除できませんでした: ${err.message}`)
    } finally {
      setBusy("")
    }
  }

  const openCount = items.filter(item => item.status !== "done").length
  const shown = filter === "open" ? items.filter(item => item.status !== "done") : items

  return (
    <section className="admin-inbox">
      <div className="admin-inbox-head">
        <h2>
          お問い合わせ
          {openCount > 0 && <span className="admin-inbox-badge">未対応 {openCount}</span>}
        </h2>
        <div className="admin-inbox-tools">
          <div className="admin-inbox-tabs" role="tablist">
            <button type="button" className={filter === "open" ? "active" : ""} onClick={() => setFilter("open")}>未対応</button>
            <button type="button" className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>すべて（{items.length}）</button>
          </div>
          <button type="button" className="admin-inbox-reload" onClick={load} disabled={loading}>再読み込み</button>
        </div>
      </div>

      {error && <div className="admin-error">{error}</div>}

      {loading ? (
        <div className="admin-empty">読み込み中...</div>
      ) : shown.length === 0 ? (
        <div className="admin-empty">{filter === "open" ? "未対応のお問い合わせはありません。" : "お問い合わせはまだありません。"}</div>
      ) : (
        <div className="admin-inbox-list">
          {shown.map(item => {
            const sender = item.uid ? users.find(user => user.uid === item.uid) : null
            const senderName = sender
              ? (sender.profile.displayName || sender.profile.discord?.globalName || sender.profile.discord?.username || sender.profile.google?.name || "名称未設定")
              : ""
            const done = item.status === "done"
            const replies = replyList(item)
            const waitingUser = replies.length > 0 && replies[replies.length - 1].by === "user"
            return (
              <article className={`admin-inbox-item ${done ? "done" : ""}`} key={item.id}>
                <div className="admin-inbox-meta">
                  <span className={`admin-inbox-cat cat-${item.category}`}>{contactCategoryLabel(item.category)}</span>
                  <span>{formatContactDate(item.createdAt)}</span>
                  {waitingUser && !done && <span className="admin-inbox-new">相手から追加の返信</span>}
                  {item.unread && <span className="admin-inbox-unread">相手は返信をまだ見ていません</span>}
                  {done && <span className="admin-inbox-done">対応済み {item.handledAt ? formatContactDate(item.handledAt) : ""}</span>}
                </div>
                <p className="admin-inbox-message">{item.message}</p>
                <dl className="admin-inbox-from">
                  <div><dt>名前</dt><dd>{item.name || "（未入力）"}</dd></div>
                  <div><dt>返信先</dt><dd>{item.email ? <a href={mailtoLink(item, "")}>{item.email}</a> : "（未入力）"}</dd></div>
                  <div><dt>アカウント</dt><dd>{item.uid ? <>{senderName && `${senderName} `}<code>{item.uid}</code></> : "サインインなし"}</dd></div>
                </dl>

                {replies.length > 0 && (
                  <ol className="admin-thread">
                    {replies.map(reply => (
                      <li className={`admin-thread-item by-${reply.by}`} key={reply.id}>
                        <span>{reply.by === "admin" ? "運営" : "相手"}・{formatContactDate(reply.createdAt)}</span>
                        <p>{reply.body}</p>
                      </li>
                    ))}
                  </ol>
                )}

                {item.uid || item.email ? (
                  <ReplyBox item={item} busy={busy !== ""} onSend={sendReply} />
                ) : (
                  <p className="admin-reply-note">サインインなし・返信先メールなしのお問い合わせのため、返信できません。</p>
                )}

                <div className="admin-inbox-actions">
                  {done ? (
                    <button type="button" onClick={() => setStatus(item, "open")} disabled={busy !== ""}>未対応に戻す</button>
                  ) : (
                    <button type="button" onClick={() => setStatus(item, "done")} disabled={busy !== ""}>返信せずに対応済みにする</button>
                  )}
                  <button type="button" className="admin-danger" onClick={() => removeItem(item)} disabled={busy !== ""}>削除</button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
