import { useEffect, useState } from "react"
import { equalTo, onValue, orderByChild, query, ref } from "firebase/database"
import { database } from "../../firebase/config"
import { CONTACT_PATH, lastReply } from "../../utils/contact.js"

// サインイン中の利用者が自分で送ったお問い合わせ（返信を含む）をリアルタイムで読む。
// ルールでは orderByChild("uid").equalTo(自分の uid) の問い合わせだけが許可されている
export function useMyContacts(user) {
  const uid = user?.uid || ""
  const [state, setState] = useState({ uid: "", items: [], loaded: false, error: "" })

  useEffect(() => {
    if (!uid) return undefined
    const contactsQuery = query(ref(database, CONTACT_PATH), orderByChild("uid"), equalTo(uid))
    return onValue(
      contactsQuery,
      snapshot => {
        const value = snapshot.exists() ? snapshot.val() : {}
        const items = Object.entries(value || {})
          .map(([id, data]) => ({ id, ...(data || {}) }))
          .sort((a, b) => {
            const at = Number(lastReply(a)?.createdAt || a.createdAt || 0)
            const bt = Number(lastReply(b)?.createdAt || b.createdAt || 0)
            return bt - at
          })
        setState({ uid, items, loaded: true, error: "" })
      },
      err => {
        console.error("My contacts load error:", err)
        setState({ uid, items: [], loaded: true, error: "お問い合わせの一覧を読み込めませんでした。" })
      }
    )
  }, [uid])

  // ログアウトや切り替え直後は、前のユーザーの結果を見せない
  if (!uid || state.uid !== uid) return { items: [], loaded: Boolean(!uid), error: "" }
  return state
}
