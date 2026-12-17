import { useEffect, useState } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { Navigate } from "react-router-dom"
import { auth } from "../firebase/config"
import { isBetaUser } from "../utils/admin"

// β機能のページ用。管理者とβユーザーだけが入れる
function BetaGuard({ children }) {
  const [state, setState] = useState("checking")

  useEffect(() => {
    let active = true
    const unsubscribe = onAuthStateChanged(auth, async user => {
      const allowed = user ? await isBetaUser(user) : false
      if (active) setState(allowed ? "allowed" : "denied")
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  if (state === "checking") {
    return <div>利用権限を確認しています...</div>
  }

  if (state === "denied") {
    return <Navigate to="/" replace />
  }

  return children
}

export default BetaGuard
