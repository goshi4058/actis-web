import { useEffect, useState } from "react"
import { get, ref, update } from "firebase/database"
import { useNavigate } from "react-router-dom"
import { onAuthStateChanged } from "firebase/auth"
import { auth, database } from "../firebase/config"
import { clearRoles, isAdminUser } from "../utils/admin"
import { clearDatasetCache, ensureSlimDatasets, readDatasetNode } from "../data/datasetStore"
import ContactInbox from "../components/admin/ContactInbox.jsx"
import "./Admin.css"

function countObject(value) {
  return value && typeof value === "object" ? Object.keys(value).length : 0
}

// ダイヤに保存してある本数（アップロード時に数えたもの）
function datasetTrainCount(dataset) {
  const count = Number(dataset?.kudariCount || 0) + Number(dataset?.noboriCount || 0)
  return count || null
}

function datasetLineCount(dataset) {
  return Number(dataset?.fileCount || (Array.isArray(dataset?.files) ? dataset.files.length : 0)) || null
}

// ユーザーIDの一覧だけを取る（REST の shallow。列車などの中身は送られてこない）
async function listUserIds() {
  const url = database?.app?.options?.databaseURL
  if (!url || typeof fetch !== "function") return null
  const token = await auth.currentUser.getIdToken()
  const response = await fetch(`${url}/users.json?shallow=true&auth=${encodeURIComponent(token)}`)
  if (!response.ok) throw new Error(`ユーザー一覧の取得に失敗しました（${response.status}）`)
  return Object.keys((await response.json()) || {})
}

// 同時に読みすぎないよう、数件ずつ順に処理する
async function mapLimited(items, limit, task) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await task(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

function datasetName(dataset, id) {
  return dataset?.name || dataset?.files?.[0]?.fileName || id || "名称未設定ダイヤ"
}

function Admin() {
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [admin, setAdmin] = useState(false)
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState("")
  const [roles, setRoles] = useState({ admins: {}, beta: {} })

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const currentUser = auth.currentUser
      if (!currentUser || !(await isAdminUser(currentUser))) {
        setAdmin(false)
        return
      }
      setAdmin(true)

      // 以前は users をまるごと読んでいた（全員の列車まで届いて重い）。
      // ID の一覧だけを取り、ユーザーごとにプロフィールとダイヤの概要だけを読む
      const uids = await listUserIds()
      let entries
      if (uids) {
        entries = await mapLimited(uids, 6, async uid => {
          // 古いダイヤに残っている重い項目を先に取り除く（ユーザー本人が開いたときと同じ処理）
          await ensureSlimDatasets(uid)
          const [profileSnap, datasetsSnap] = await Promise.all([
            get(ref(database, `users/${uid}/profile`)),
            get(ref(database, `users/${uid}/datasets`)),
          ])
          return [uid, { profile: profileSnap.val(), datasets: datasetsSnap.val() }]
        })
      } else {
        const snapshot = await get(ref(database, "users"))
        entries = Object.entries(snapshot.exists() ? snapshot.val() || {} : {})
      }
      const list = entries.map(([uid, data]) => {
        const item = data && typeof data === "object" ? data : {}
        return {
          uid,
          profile: item.profile || {},
          datasets: item.datasets || {}
        }
      }).sort((a, b) => {
        const at = Number(a.profile.updatedAt || a.profile.createdAt || 0)
        const bt = Number(b.profile.updatedAt || b.profile.createdAt || 0)
        return bt - at
      })
      setUsers(list)
      const [adminsSnap, betaSnap] = await Promise.all([
        get(ref(database, "roles/admins")),
        get(ref(database, "roles/beta")),
      ])
      setRoles({ admins: adminsSnap.val() || {}, beta: betaSnap.val() || {} })
    } catch (err) {
      console.error("Admin load error:", err)
      setError("管理データを取得できませんでした。Firebaseの管理者用ルールも確認してください。")
    } finally {
      setLoading(false)
      setChecking(false)
    }
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async user => {
      if (!user || !(await isAdminUser(user))) {
        setAdmin(false)
        setChecking(false)
        setLoading(false)
        return
      }
      load()
    })
    return unsubscribe
  }, [])

  const deleteDataset = async (user, datasetId) => {
    const dataset = user.datasets[datasetId] || {}
    const name = datasetName(dataset, datasetId)
    if (!window.confirm(`「${name}」をユーザー「${user.profile.displayName || user.uid}」から削除しますか？\n\n関連する列車・路線も削除します。この操作は元に戻せません。`)) return

    try {
      setBusy(`dataset:${user.uid}:${datasetId}`)
      const updates = {}
      updates[`users/${user.uid}/datasets/${datasetId}`] = null
      const [trains, lines] = await Promise.all([
        readDatasetNode(user.uid, "trains", datasetId),
        readDatasetNode(user.uid, "lines", datasetId),
      ])
      Object.keys(trains).forEach(id => { updates[`users/${user.uid}/trains/${id}`] = null })
      Object.keys(lines).forEach(id => { updates[`users/${user.uid}/lines/${id}`] = null })
      await update(ref(database), updates)
      clearDatasetCache(datasetId)
      await load()
    } catch (err) {
      console.error("Admin dataset delete error:", err)
      setError(`データセットの削除に失敗しました: ${err.message}`)
    } finally {
      setBusy("")
    }
  }

  // βユーザー（β札の付いた機能を使える人）の付け外し
  const setUserBeta = async (user, beta) => {
    const name = user.profile.displayName || user.profile.email || user.uid
    if (!window.confirm(`ユーザー「${name}」を${beta ? "βユーザーにします" : "βユーザーから外します"}。よろしいですか？`)) return
    try {
      setBusy(`beta:${user.uid}`)
      await update(ref(database), { [`roles/beta/${user.uid}`]: beta ? true : null })
      clearRoles(user.uid)
      setRoles(current => {
        const next = { ...current.beta }
        if (beta) next[user.uid] = true
        else delete next[user.uid]
        return { ...current, beta: next }
      })
    } catch (err) {
      console.error("Admin beta update error:", err)
      setError(`βユーザーの変更に失敗しました: ${err.message}`)
    } finally {
      setBusy("")
    }
  }

  const setUserBan = async (user, banned) => {
    if (user.uid === auth.currentUser?.uid) {
      setError("現在ログインしている管理者自身はBANできません。")
      return
    }

    const name = user.profile.displayName || user.profile.email || user.uid
    const action = banned ? "BAN" : "BAN解除"
    if (!window.confirm(`ユーザー「${name}」を${action}しますか？${banned ? "\n\\nBANされたユーザーはACTISを利用できなくなります。" : ""}`)) return

    try {
      setBusy(`ban:${user.uid}`)
      await update(ref(database), {
        [`users/${user.uid}/profile/banned`]: banned,
        [`users/${user.uid}/profile/banUpdatedAt`]: Date.now(),
        [`users/${user.uid}/profile/banUpdatedBy`]: auth.currentUser?.uid || ""
      })
      await load()
    } catch (err) {
      console.error("Admin ban update error:", err)
      setError(`BAN状態の変更に失敗しました: ${err.message}`)
    } finally {
      setBusy("")
    }
  }

  const deleteUserData = async user => {
    if (user.uid === auth.currentUser?.uid) {
      setError("現在ログインしている管理者自身のデータは、この画面から削除できません。")
      return
    }
    const name = user.profile.displayName || user.profile.email || user.uid
    if (!window.confirm(`ユーザー「${name}」のACTISデータをすべて削除しますか？\n\nプロフィール、ダイヤ、列車、路線などのデータが削除されます。Firebase Authenticationのアカウント自体は削除されません。\n\nこの操作は元に戻せません。`)) return

    try {
      setBusy(`user:${user.uid}`)
      await update(ref(database), { [`users/${user.uid}`]: null })
      await load()
    } catch (err) {
      console.error("Admin user data delete error:", err)
      setError(`ユーザーデータの削除に失敗しました: ${err.message}`)
    } finally {
      setBusy("")
    }
  }

  if (checking || loading) {
    return <div className="admin-page"><div className="admin-loading">管理者権限を確認しています...</div></div>
  }

  if (!admin) {
    return (
      <div className="admin-page">
        <div className="admin-forbidden">
          <strong>管理者専用ページです。</strong>
          <p>このアカウントには管理権限がありません。</p>
          <button type="button" onClick={() => navigate("/dashboard")}>ダッシュボードへ戻る</button>
        </div>
      </div>
    )
  }

  const datasetCount = users.reduce((sum, user) => sum + countObject(user.datasets), 0)
  const trainCount = users.reduce((sum, user) => sum + Object.values(user.datasets).reduce((n, dataset) => n + (datasetTrainCount(dataset) || 0), 0), 0)

  return (
    <div className="admin-page">
      <header className="admin-header">
        <div>
          <p className="admin-eyebrow">ADMINISTRATION</p>
          <h1>ACTIS管理センター</h1>
          <p>ACTISに登録されているアカウントとデータを遠隔管理します。</p>
        </div>
        <span className="admin-self">管理者モード</span>
      </header>

      {error && <div className="admin-error">{error}</div>}

      <section className="admin-stats">
        <div className="admin-stat"><span>アカウントデータ</span><strong>{users.length}</strong></div>
        <div className="admin-stat"><span>データセット</span><strong>{datasetCount}</strong></div>
        <div className="admin-stat"><span>列車データ</span><strong>{trainCount}</strong></div>
      </section>

      <ContactInbox users={users} />

      <section className="admin-user-list">
        {users.length === 0 ? (
          <div className="admin-empty">登録されているACTISアカウントデータがありません。</div>
        ) : users.map(user => {
          const displayName = user.profile.discord?.globalName || user.profile.discord?.username || user.profile.google?.name || user.profile.displayName || user.profile.email || "名称未設定"
          const email = user.profile.email || user.profile.discord?.email || user.profile.google?.email || "メールアドレス未登録"
          const isSelf = user.uid === auth.currentUser?.uid
          return (
            <article className="admin-user-card" key={user.uid}>
              <div className="admin-user-head">
                <div className="admin-user-main">
                  <h2>{displayName}</h2>
                  <p>{email}</p>
                  <p><code>{user.uid}</code></p>
                </div>
                <div className="admin-user-actions">
                  {isSelf && <span className="admin-self">現在の管理者</span>}
                  {!isSelf && roles.admins[user.uid] === true && <span className="admin-self">管理者</span>}
                  {!isSelf && roles.admins[user.uid] !== true && (
                    <button
                      type="button"
                      className={roles.beta[user.uid] === true ? "admin-ban-release" : "admin-beta"}
                      disabled={busy !== ""}
                      onClick={() => setUserBeta(user, roles.beta[user.uid] !== true)}
                      title="β札の付いた機能（行路組み立てなど）を使えるようにする"
                    >
                      {busy === `beta:${user.uid}` ? "処理中..." : roles.beta[user.uid] === true ? "β 解除" : "β にする"}
                    </button>
                  )}
                  {!isSelf && (
                    <>
                      <span className={user.profile.banned ? "admin-banned" : "admin-active"}>
                        {user.profile.banned ? "BAN中" : "利用可能"}
                      </span>
                      <button
                        type="button"
                        className={user.profile.banned ? "admin-ban-release" : "admin-danger"}
                        disabled={busy !== ""}
                        onClick={() => setUserBan(user, !user.profile.banned)}
                      >
                        {busy === `ban:${user.uid}`
                          ? "処理中..."
                          : user.profile.banned
                            ? "BAN解除"
                            : "BAN"}
                      </button>
                      <button type="button" className="admin-danger" disabled={busy !== ""} onClick={() => deleteUserData(user)}>
                        {busy === `user:${user.uid}` ? "削除中..." : "全データ削除"}
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="admin-user-body">
                <div className="admin-meta">
                  <span>データセット: {countObject(user.datasets)}</span>
                  <span>列車: {Object.values(user.datasets).reduce((n, dataset) => n + (datasetTrainCount(dataset) || 0), 0)}</span>
                  <span>路線: {Object.values(user.datasets).reduce((n, dataset) => n + (datasetLineCount(dataset) || 0), 0)}</span>
                  <span>連携: {Array.isArray(user.profile.providers) ? user.profile.providers.join(" / ") : "—"}</span>
                </div>
                <div className="admin-datasets">
                  {Object.entries(user.datasets).length === 0 ? (
                    <div className="admin-empty">データセットなし</div>
                  ) : Object.entries(user.datasets).map(([id, dataset]) => (
                    <div className="admin-dataset" key={id}>
                      <div className="admin-dataset-info">
                        <strong>{datasetName(dataset, id)}</strong>
                        <span>ID: {id} / 列車 {datasetTrainCount(dataset) ?? "—"} / 路線 {datasetLineCount(dataset) ?? "—"}</span>
                      </div>
                      <button type="button" className="admin-danger" disabled={busy !== ""} onClick={() => deleteDataset(user, id)}>
                        {busy === `dataset:${user.uid}:${id}` ? "削除中..." : "削除"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          )
        })}
      </section>
    </div>
  )
}

export default Admin
