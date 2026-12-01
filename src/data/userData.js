// ユーザーのデータ（users/{uid}/...）を読む。
// ログインしていないときは、ブラウザの中で作ったサンプルダイヤを返す（Firebase には何も書かない）。
// 戻り値は Firebase の DataSnapshot と同じく exists() / val() を持つ。

import { get, ref } from "firebase/database"
import { database } from "../firebase/config"
import { buildSampleUpdates } from "./sampleDataset"

export const GUEST_UID = "guest"

let guestPromise = null

// サンプルの書き込み内容（"users/guest/..." をキーにした平たい形）を入れ子のオブジェクトにする
function loadGuestData() {
  if (!guestPromise) {
    guestPromise = buildSampleUpdates(GUEST_UID).then(updates => {
      const root = {}
      Object.entries(updates).forEach(([path, value]) => {
        const keys = path.split("/").slice(2) // "users", "guest" を除く
        let node = root
        keys.slice(0, -1).forEach(key => {
          node[key] = node[key] || {}
          node = node[key]
        })
        node[keys[keys.length - 1]] = value
      })
      return root
    })
  }
  return guestPromise
}

function snapshotOf(value) {
  const copy = value === undefined ? null : value
  return {
    exists: () => copy !== null && copy !== undefined,
    val: () => copy,
  }
}

export async function getUserData(user, subpath) {
  if (user) {
    return get(ref(database, `users/${user.uid}/${subpath}`))
  }
  const data = await loadGuestData()
  const value = String(subpath).split("/").filter(Boolean).reduce((node, key) => (node == null ? undefined : node[key]), data)
  return snapshotOf(value)
}

// ログイン状態の復元を待ってから、ログイン中のユーザー（いなければ null）を返す
export async function currentUserReady(auth) {
  if (typeof auth.authStateReady === "function") {
    await auth.authStateReady()
    return auth.currentUser
  }
  const { onAuthStateChanged } = await import("firebase/auth")
  return new Promise(resolve => {
    const unsubscribe = onAuthStateChanged(auth, user => {
      unsubscribe()
      resolve(user)
    })
  })
}
