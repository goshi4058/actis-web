// β版だけで出る操作パネル（画面右下の「β版」ボタン）。
// main.tsx から β のときだけ読み込まれる（本番のビルドには入らない）。
import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { BETA_ACCOUNTS, betaSwitchAccount, getAuth } from "firebase/auth"
import { clearAll, getRoot, ready, setValue, readRaw, updateValues } from "./mockStore.js"
import "./betaBar.css"

async function ensureProfile(user) {
  await ready
  if (!user || readRaw(`users/${user.uid}/profile`)) return
  setValue(`users/${user.uid}/profile`, {
    actisAccountId: user.uid,
    displayName: user.displayName || "βユーザー",
    email: user.email || "",
    providers: ["beta"],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  })
}

function currentAccountId() {
  const user = getAuth().currentUser
  if (!user) return "signed-out"
  return BETA_ACCOUNTS.find(account => account.uid === user.uid)?.id || "other"
}

function BetaBar() {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState("")
  const [logs, setLogs] = useState([])
  const accountId = currentAccountId()
  const user = getAuth().currentUser

  useEffect(() => {
    ensureProfile(getAuth().currentUser)
  }, [])

  // 本番なら Discord に送られる通知（画面のエラー・お問い合わせ）を、パネルを開いたときに読む
  useEffect(() => {
    if (!open) return
    ready.then(() => {
      const pick = (path, label) => Object.values(readRaw(path) || {}).map(item => ({ ...item, label }))
      setLogs([...pick("errorReports", "エラー"), ...pick("notifications", "お問い合わせ")].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 8))
    })
  }, [open])

  const switchTo = async id => {
    // "signed-out" はどのアカウントにも当たらないので、ログアウトになる
    await ensureProfile(betaSwitchAccount(id))
    window.location.reload()
  }

  const download = async () => {
    await ready
    const blob = new Blob([JSON.stringify(getRoot())], { type: "application/json" })
    const link = document.createElement("a")
    link.href = URL.createObjectURL(blob)
    link.download = `actis-beta-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  const upload = async event => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (!data || typeof data !== "object") throw new Error("形式が違います")
      if (!window.confirm("いまの β版のデータを、このファイルの内容に置き換えます。よろしいですか？")) return
      await ready
      clearAll()
      updateValues("", data)
      window.location.reload()
    } catch (error) {
      setMessage(`読み込めませんでした: ${error.message}`)
    }
  }

  const reset = async () => {
    if (!window.confirm("β版のデータ（アップロードしたダイヤ・行路など）をすべて消します。本番のデータには影響しません。よろしいですか？")) return
    await ready
    clearAll()
    await ensureProfile(getAuth().currentUser)
    window.location.reload()
  }

  return (
    <div className={`beta-bar${open ? " is-open" : ""}`}>
      <button type="button" className="beta-bar-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        β版{user ? `・${BETA_ACCOUNTS.find(account => account.id === accountId)?.label || user.displayName || "ログイン中"}` : "・未ログイン"}
      </button>
      {open && (
        <div className="beta-bar-panel" role="dialog" aria-label="β版の設定">
          <p className="beta-bar-note">
            テスト用の β版です。アップロードや保存は<strong>このブラウザの中だけ</strong>に入り、本番のサーバーには送られません。
          </p>
          <label className="beta-bar-row">
            <span>ログイン</span>
            <select value={accountId} onChange={event => switchTo(event.target.value)}>
              {BETA_ACCOUNTS.map(account => (
                <option key={account.id} value={account.id}>{account.label}</option>
              ))}
              {accountId === "other" && <option value="other">メールでログイン中</option>}
              <option value="signed-out">ログアウト（ゲスト）</option>
            </select>
          </label>
          <div className="beta-bar-actions">
            <button type="button" onClick={download}>データを書き出す</button>
            <label className="beta-bar-file">
              データを読み込む
              <input type="file" accept="application/json,.json" onChange={upload} />
            </label>
            <button type="button" className="is-danger" onClick={reset}>データを全部消す</button>
          </div>
          <div className="beta-bar-logs">
            <b>本番なら Discord に送られる通知</b>
            {logs.length === 0 && <small>まだありません</small>}
            {logs.map((item, index) => (
              <small key={index}>
                {new Date(item.at).toLocaleTimeString("ja-JP")} {item.label}: {item.message || `お問い合わせ ${item.id}`}
              </small>
            ))}
          </div>
          <p className="beta-bar-hint">Discord・Google のログインと、アカウント連携は β版では使えません。</p>
          {message && <p className="beta-bar-error">{message}</p>}
        </div>
      )}
    </div>
  )
}

const host = document.createElement("div")
host.id = "actis-beta-bar"
document.body.appendChild(host)
createRoot(host).render(<BetaBar />)
document.title = `[β] ${document.title}`
