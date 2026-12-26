import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState
} from "react"

import {
  get,
  ref
} from "firebase/database"

import {
  onAuthStateChanged
} from "firebase/auth"

import {
  auth,
  database
} from "../firebase/config"


import { clearDatasetCache, ensureSlimDatasets } from "../data/datasetStore"


const STORAGE_KEY =
  "actis.selectedDatasetId"


const DatasetContext =
  createContext(null)


function waitForUser() {

  return new Promise(
    resolve => {

      if (auth.currentUser) {

        resolve(auth.currentUser)

        return

      }

      const unsubscribe =
        onAuthStateChanged(
          auth,
          user => {

            unsubscribe()
            resolve(user)

          }
        )

    }
  )

}


function normalizeDataset(id, value) {

  const data =
    value &&
    typeof value === "object"
      ? value
      : {}

  const files =
    Array.isArray(data.files)
      ? data.files
      : []

  const firstFile =
    files[0] &&
    typeof files[0] === "object"
      ? files[0]
      : {}

  return {
    id,
    ...data,
    files,

    fileName:
      data.fileName ||
      firstFile.fileName ||
      files
        .map(file => file?.fileName)
        .filter(Boolean)
        .join(", "),

    railwayName:
      data.railwayName ||
      firstFile.railwayName ||
      files
        .map(file => file?.railwayName)
        .filter(Boolean)
        .join(" / ")
  }

}


export function DatasetProvider({ children }) {

  const [
    datasets,
    setDatasets
  ] = useState([])

  const [
    selectedDatasetId,
    setSelectedDatasetIdState
  ] = useState(
    () =>
      localStorage.getItem(STORAGE_KEY) || ""
  )

  const [
    loading,
    setLoading
  ] = useState(true)

  const [
    error,
    setError
  ] = useState("")


  const setSelectedDatasetId = value => {

    setSelectedDatasetIdState(
      current => {

        const next =
          typeof value === "function"
            ? value(current)
            : value || ""

        if (next) {
          localStorage.setItem(
            STORAGE_KEY,
            next
          )
        }
        else {
          localStorage.removeItem(
            STORAGE_KEY
          )
        }

        return next

      }
    )

  }


  const reloadDatasets = async (
    preferredId = ""
  ) => {

    const user =
      await waitForUser()

    if (!user) {

      setDatasets([])
      setSelectedDatasetIdState("")
      return []

    }

    // 古いダイヤに残っている重い項目を一度だけ取り除いてから読む
    await ensureSlimDatasets(user.uid)

    const snapshot =
      await get(
        ref(
          database,
          `users/${user.uid}/datasets`
        )
      )

    const value =
      snapshot.exists()
        ? snapshot.val()
        : {}

    // 読んでいるあいだにログアウト・別の人へ切り替わったら捨てる
    if (auth.currentUser?.uid !== user.uid) return []

    const list =
      Object.entries(value)
        .map(
          ([id, dataset]) =>
            normalizeDataset(
              id,
              dataset
            )
        )
        .sort(
          (a, b) =>
            Number(
              b.uploadedAt ||
              b.createdAt ||
              0
            ) -
            Number(
              a.uploadedAt ||
              a.createdAt ||
              0
            )
        )

    setDatasets(list)

    const stored =
      preferredId ||
      localStorage.getItem(
        STORAGE_KEY
      )

    const selected =
      list.some(
        dataset =>
          dataset.id === stored
      )
        ? stored
        : list[0]?.id || ""

    setSelectedDatasetIdState(selected)

    if (selected) {
      localStorage.setItem(
        STORAGE_KEY,
        selected
      )
    }
    else {
      localStorage.removeItem(
        STORAGE_KEY
      )
    }

    return list

  }


  // 保存した項目だけを手元の一覧にも入れる（設定を1つ変えるたびに一覧を全部読み直さないように）。
  // field は "boardSettings" や "staffNotes/{キー}" のようなパス
  const patchDataset = (ids, field, value) => {
    const targets = new Set(ids)
    const [head, tail] = field.split("/")
    setDatasets(current => current.map(item => {
      if (!targets.has(item.id)) return item
      if (!tail) return { ...item, [head]: value }
      const next = { ...(item[head] || {}), [tail]: value }
      if (value === null || value === undefined) delete next[tail]
      return { ...item, [head]: next }
    }))
  }


  // ログイン中の人が変わるたびに読み直す。
  // 以前は最初に開いたときの1回だけだったので、ログインした直後は「ダイヤなし」のまま、
  // ログアウトしたあとは前の人のダイヤが（再読み込みするまで）残っていた
  useEffect(() => {
    let cancelled = false
    let lastUid

    const unsubscribe = onAuthStateChanged(auth, async user => {
      const uid = user?.uid || ""
      if (uid === lastUid) return
      const switched = lastUid !== undefined
      lastUid = uid

      if (switched) {
        setDatasets([])
        setSelectedDatasetIdState("")
        clearDatasetCache()
      }
      setError("")
      setLoading(true)
      try {
        await reloadDatasets()
      }
      catch (err) {
        console.error("Dataset load error:", err)
        if (!cancelled && lastUid === uid) setError(err.message)
      }
      finally {
        if (!cancelled && lastUid === uid) setLoading(false)
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])


  const selectedDataset =
    useMemo(
      () =>
        datasets.find(
          dataset =>
            dataset.id ===
            selectedDatasetId
        ) || null,
      [
        datasets,
        selectedDatasetId
      ]
    )


  const value =
    useMemo(
      () => ({
        datasets,
        selectedDataset,
        selectedDatasetId,
        setSelectedDatasetId,
        reloadDatasets,
        patchDataset,
        loading,
        error
      }),
      [
        datasets,
        selectedDataset,
        selectedDatasetId,
        loading,
        error
      ]
    )


  return (
    <DatasetContext.Provider value={value}>
      {children}
    </DatasetContext.Provider>
  )

}


export function useDataset() {

  const context =
    useContext(DatasetContext)

  if (!context) {
    throw new Error(
      "useDataset must be used inside DatasetProvider"
    )
  }

  return context

}


export default DatasetContext
