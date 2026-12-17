// 管理者・βユーザーの判定
//
// 以前はフロントと database.rules.json に UID を直書きしていた。
// 今は Firebase の roles に置く（ルールも同じ場所を見る）:
//   roles/admins/{uid} = true   管理者（管理センター・実験ページなど。β機能も使える）
//   roles/beta/{uid}   = true   βユーザー（メニューで「β」札が付いた機能）
// 本人は自分の分だけ読める。書けるのは管理者だけ（管理センターの「β」ボタン）。

import { get, ref } from "firebase/database"
import { database } from "../firebase/config"

const NONE = Object.freeze({ admin: false, beta: false })
const cache = new Map()

/** ユーザーの役割を読む（uid ごとに1回だけ読み、結果を使い回す） */
export function loadRoles(user) {
  const uid = user?.uid
  if (!uid) return Promise.resolve(NONE)
  if (!cache.has(uid)) {
    const promise = Promise.all([
      get(ref(database, `roles/admins/${uid}`)),
      get(ref(database, `roles/beta/${uid}`)),
    ])
      .then(([admin, beta]) => {
        const isAdmin = admin.val() === true
        return { admin: isAdmin, beta: isAdmin || beta.val() === true }
      })
      .catch(error => {
        console.warn("役割を読み込めませんでした", error)
        cache.delete(uid)
        return NONE
      })
    cache.set(uid, promise)
  }
  return cache.get(uid)
}

/** 役割を変えたあとに呼ぶ（次に読むときは Firebase から読み直す） */
export function clearRoles(uid = null) {
  if (uid) cache.delete(uid)
  else cache.clear()
}

export async function isAdminUser(user) {
  return (await loadRoles(user)).admin
}

export async function isBetaUser(user) {
  return (await loadRoles(user)).beta
}
