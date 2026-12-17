import { useEffect, useState } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { Navigate } from "react-router-dom"
import { auth } from "../firebase/config"
import { isAdminUser } from "../utils/admin"

function AdminGuard({ children }) {
  const [state, setState] = useState("checking")

  useEffect(() => {
    let active = true
    const unsubscribe = onAuthStateChanged(auth, async user => {
      const allowed = user ? await isAdminUser(user) : false
      if (active) setState(allowed ? "allowed" : "denied")
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  if (state === "checking") {
    return <div>管理者権限を確認しています...</div>
  }

  if (state === "denied") {
    return <Navigate to="/" replace />
  }

  return children
}

export default AdminGuard
