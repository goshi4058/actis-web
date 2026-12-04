import { useMemo } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { get, ref } from "firebase/database"
import { auth, database } from "../firebase/config"
import { sharePath, useShare } from "../context/ShareContext"

// ページがダイヤのデータを読むときの窓口。
// ふだんは users/{uid}/... を読み、共有ダイヤを見ているときは
// sharedDatasets/{shareId} の中身（読み込み済み）から返す。

function currentUser() {
  return new Promise(resolve => {
    if (auth.currentUser) {
      resolve(auth.currentUser)
      return
    }
    const unsubscribe = onAuthStateChanged(auth, user => {
      unsubscribe()
      resolve(user)
    })
  })
}

// Firebase の DataSnapshot と同じ使い方ができる形
function snapshotOf(value) {
  const exists = value !== undefined && value !== null
  return {
    exists: () => exists,
    val: () => (exists ? value : null),
  }
}

// users/{uid} からの相対パスを、共有ダイヤの中身に読み替える
function pickShared(data, subpath) {
  const parts = String(subpath || "").split("/").filter(Boolean)
  if (parts[0] === "trains") {
    return parts[1] ? data?.trains?.[parts[1]] : data?.trains
  }
  if (parts[0] === "lines") {
    return parts[1] ? data?.lines?.[parts[1]] : data?.lines
  }
  if (parts[0] === "datasets" && parts[2] === "crewRosters") {
    return data?.crewRosters
  }
  return null
}

export function useDataSource() {
  const { shareId, data } = useShare()

  return useMemo(() => {
    const isShared = Boolean(shareId)
    return {
      isShared,
      shareId,
      // アプリ内リンク。共有中は /share/:shareId の下に付け替える
      to: path => (isShared ? sharePath(shareId, path) : path),
      // ログイン中のユーザー。共有中はログインしていなくても読めるので、代わりの値を返す
      getUser: async () => (isShared ? { uid: "", isShareViewer: true } : currentUser()),
      // users/{uid}/{subpath} を読む。ログインしていなければ null
      read: async subpath => {
        if (isShared) return snapshotOf(pickShared(data, subpath))
        const user = await currentUser()
        if (!user) return null
        return get(ref(database, `users/${user.uid}/${subpath}`))
      },
    }
  }, [shareId, data])
}
