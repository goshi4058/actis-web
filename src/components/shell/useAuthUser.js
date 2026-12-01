import { useEffect, useState } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { auth } from "../../firebase/config"
import { isAdminUser, isBetaUser } from "../../utils/admin"

// ログイン中ユーザーと管理者・βユーザーのフラグ
export function useAuthUser() {
  const [user, setUser] = useState(() => auth.currentUser)
  const [authChecked, setAuthChecked] = useState(false)

  useEffect(() => onAuthStateChanged(auth, value => {
    setUser(value)
    setAuthChecked(true)
  }), [])

  return { user, isAdmin: isAdminUser(user), isBeta: isBetaUser(user), authChecked }
}
