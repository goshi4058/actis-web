import { useEffect, useState } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { auth } from "../../firebase/config"
import { isAdminUser } from "../../utils/admin"

// ログイン中ユーザーと管理者フラグ
export function useAuthUser() {
  const [user, setUser] = useState(() => auth.currentUser)
  const [authChecked, setAuthChecked] = useState(false)

  useEffect(() => onAuthStateChanged(auth, value => {
    setUser(value)
    setAuthChecked(true)
  }), [])

  return { user, isAdmin: isAdminUser(user), authChecked }
}
