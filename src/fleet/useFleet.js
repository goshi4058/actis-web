// 編成表と運用への割り当てを読み書きする（ログイン中のユーザーのデータだけ。共有ダイヤでは使わない）
import { useCallback, useEffect, useState } from "react"
import { get, ref, update } from "firebase/database"
import { onAuthStateChanged } from "firebase/auth"
import { auth, database } from "../firebase/config"
import { fleetKeyOf } from "./fleetModel"

function useUid() {
  const [uid, setUid] = useState(() => auth.currentUser?.uid || null)
  useEffect(() => onAuthStateChanged(auth, user => setUid(user?.uid || null)), [])
  return uid
}

/**
 * dataset: 選択中のデータセット。siblings: 同じグループのデータセット（編成表は共通、割り当てはダイヤごと）
 */
export function useFleet(dataset, siblings = []) {
  const uid = useUid()
  const fleetKey = fleetKeyOf(dataset)
  const datasetId = dataset?.id || ""
  const siblingIds = (siblings.length ? siblings : dataset ? [dataset] : []).map(item => item.id).join("|")
  const [state, setState] = useState({ loading: true, fleet: {}, assign: {}, opCars: {}, allAssign: {} })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!uid || !fleetKey) {
      setState({ loading: false, fleet: {}, assign: {}, opCars: {}, allAssign: {} })
      return undefined
    }
    let cancelled = false
    const ids = siblingIds ? siblingIds.split("|") : []
    Promise.all([
      get(ref(database, `users/${uid}/fleets/${fleetKey}`)),
      ...ids.map(id => get(ref(database, `users/${uid}/datasets/${id}/fleetAssign`))),
      get(ref(database, `users/${uid}/datasets/${datasetId}/opCars`)),
    ]).then(([fleetSnap, ...rest]) => {
      if (cancelled) return
      const opCarsSnap = rest.pop()
      const allAssign = {}
      ids.forEach((id, index) => { allAssign[id] = rest[index]?.exists() ? rest[index].val() : {} })
      setState({
        loading: false,
        fleet: fleetSnap.exists() ? fleetSnap.val() : {},
        assign: allAssign[datasetId] || {},
        opCars: opCarsSnap.exists() ? opCarsSnap.val() : {},
        allAssign,
      })
    }).catch(error => {
      console.error("編成表を読み込めませんでした", error)
      if (!cancelled) setState(current => ({ ...current, loading: false, error: error.message }))
    })
    return () => { cancelled = true }
  }, [uid, fleetKey, datasetId, siblingIds, version])

  // paths: { "fleet/...": value, "assign/{opKey}": id, "opCars/{opKey}": n } の相対パス
  const save = useCallback(async paths => {
    if (!uid || !fleetKey) throw new Error("ログインしてダイヤを選んでください")
    const updates = {}
    Object.entries(paths).forEach(([path, value]) => {
      const [head, ...rest] = path.split("/")
      const tail = rest.join("/")
      if (head === "fleet") updates[`users/${uid}/fleets/${fleetKey}${tail ? `/${tail}` : ""}`] = value
      else if (head === "assign") updates[`users/${uid}/datasets/${datasetId}/fleetAssign/${tail}`] = value
      else if (head === "opCars") updates[`users/${uid}/datasets/${datasetId}/opCars/${tail}`] = value
    })
    await update(ref(database), updates)
    setVersion(value => value + 1)
  }, [uid, fleetKey, datasetId])

  return { ...state, uid, fleetKey, save, reload: () => setVersion(value => value + 1) }
}
