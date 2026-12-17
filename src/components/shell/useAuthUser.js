import { useEffect, useState } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { auth } from "../../firebase/config"
import { loadRoles } from "../../utils/admin"

// ログイン中ユーザーと管理者・βユーザーのフラグ（役割は Firebase の roles から読む）
export function useAuthUser() {
  const [user, setUser] = useState(() => auth.currentUser)
  const [authChecked, setAuthChecked] = useState(false)
  const [roles, setRoles] = useState({ uid: null, admin: false, beta: false })

  useEffect(() => onAuthStateChanged(auth, value => {
    setUser(value)
    setAuthChecked(true)
  }), [])

  useEffect(() => {
    let active = true
    loadRoles(user).then(result => {
      if (active) setRoles({ uid: user?.uid || null, ...result })
    })
    return () => { active = false }
  }, [user])

  // 別のユーザーの役割が残って見えないように、uid が合うときだけ使う
  const current = roles.uid && roles.uid === user?.uid ? roles : { admin: false, beta: false }
  return { user, isAdmin: current.admin, isBeta: current.beta, authChecked }
}
