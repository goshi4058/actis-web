import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { useLocation } from "react-router-dom"
import { get, ref } from "firebase/database"
import { database } from "../firebase/config"
import { unpackTrains } from "../data/trainCodec"
import { hasRosters, unitRosters } from "../event/unitRosters"
import DatasetContext, { useDataset } from "./DatasetContext"

// 共有ダイヤ（/share/:shareId 以下）を見ているあいだの状態。
// 共有中は DatasetContext を「共有ダイヤ1つだけ」に差し替えるので、
// 各ページは自分のデータと同じ書き方のまま共有ダイヤを表示できる。
//
// 運転会（/event/:eventId 以下）も、開催用に写したダイヤ（sessionData）を同じ仕組みで見せる。
// そのときの shareId は "event:" + 運転会のID。リンクは sharePath がそれぞれのパスにする
const ShareContext = createContext({ shareId: "", data: null, loading: false, error: "", dataset: null, reload: () => {} })

const SHARE_PATH = /^\/share\/([^/]+)/
const EVENT_PATH = /^\/event\/([^/]+)/
const EVENT_PREFIX = "event:"

// 運転会を見ているときだけ、運転会のID
export function eventIdOf(shareId) {
  return String(shareId || "").startsWith(EVENT_PREFIX) ? shareId.slice(EVENT_PREFIX.length) : ""
}

export function eventPath(eventId, path = "") {
  return sharePath(EVENT_PREFIX + eventId, path)
}

export function shareIdFromPath(pathname) {
  const event = EVENT_PATH.exec(pathname || "")
  const match = event || SHARE_PATH.exec(pathname || "")
  if (!match) return ""
  const prefix = event ? EVENT_PREFIX : ""
  try {
    return prefix + decodeURIComponent(match[1])
  } catch {
    return prefix + match[1]
  }
}

// 共有ダイヤのページへのパス（/share/:shareId + path）
export function sharePath(shareId, path = "") {
  const eventId = eventIdOf(shareId)
  const base = eventId ? `/event/${encodeURIComponent(eventId)}` : `/share/${encodeURIComponent(shareId)}`
  if (!path || path === "/") return base
  return `${base}${path.startsWith("/") ? path : `/${path}`}`
}

// 共有ダイヤの元のデータセットID（列車・路線の datasetId と一致させる）
function sourceDatasetIdOf(data) {
  const dataset = data?.dataset || {}
  if (dataset.sourceDatasetId) return dataset.sourceDatasetId
  const firstTrain = Object.values(data?.trains || {}).find(train => train?.datasetId)
  if (firstTrain) return firstTrain.datasetId
  const firstLine = Object.values(data?.lines || {}).find(line => line?.datasetId)
  if (firstLine) return firstLine.datasetId
  return "shared"
}

function sharedDatasetOf(shareId, data) {
  if (!data) return null
  const dataset = data.dataset || {}
  const files = Array.isArray(dataset.files) ? dataset.files : []
  return {
    ...dataset,
    id: sourceDatasetIdOf(data),
    files,
    fileName: dataset.fileName || files.map(file => file?.fileName).filter(Boolean).join(", "),
    railwayName: dataset.railwayName || files.map(file => file?.railwayName).filter(Boolean).join(" / "),
    shareId,
    isShared: true,
    // 共有ダイヤは1つだけなので、ダイヤのタブ（groupId）は出さない
    groupId: null,
  }
}

export function ShareProvider({ children }) {
  const location = useLocation()
  const shareId = shareIdFromPath(location.pathname)
  const ownDatasets = useDataset()
  const [state, setState] = useState({ id: "", data: null, loading: false, error: "" })
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion(value => value + 1), [])

  // 依存は shareId だけにする。state.id を入れると、下の setState で effect が再実行され、
  // その前の後始末（cancelled = true）で読み込み結果が捨てられて「読み込み中...」のまま止まる
  // （モックのように get がすぐ返る環境では再現しない）。同じ共有ダイヤ内のページ移動では shareId が
  // 変わらないので読み直さない
  useEffect(() => {
    if (!shareId) return undefined
    let cancelled = false
    const eventId = eventIdOf(shareId)
    const noun = eventId ? "運転会" : "共有ダイヤ"
    // 読み直し（reload）のあいだは、今の内容を出したままにする
    setState(current => (current.id === shareId && current.data
      ? current
      : { id: shareId, data: null, loading: true, error: "" }))
    get(ref(database, eventId ? `sessionData/${eventId}` : `sharedDatasets/${shareId}`))
      .then(snapshot => {
        if (cancelled) return
        if (!snapshot.exists()) {
          setState({ id: shareId, data: null, loading: false, error: `この${noun}は存在しないか、公開が終了しています。` })
          return
        }
        const data = snapshot.val()
        const trains = unpackTrains(data?.trains, data?.lines)
        // 運転会で行路がなければ、運用ごとの担当を行路の代わりにする
        const byUnit = Boolean(eventId) && !hasRosters(data?.crewRosters)
        setState({
          id: shareId,
          data: { ...data, trains, ...(byUnit ? { crewRosters: unitRosters(trains), rostersByUnit: true } : {}) },
          loading: false,
          error: "",
        })
      })
      .catch(error => {
        console.error("Shared dataset load error:", error)
        if (!cancelled) {
          setState(current => (current.id === shareId && current.data
            ? current
            : { id: shareId, data: null, loading: false, error: `${noun}を読み込めませんでした。` }))
        }
      })
    return () => {
      cancelled = true
    }
  }, [shareId, version])

  const current = state.id === shareId ? state : { data: null, loading: Boolean(shareId), error: "" }
  const dataset = useMemo(() => sharedDatasetOf(shareId, current.data), [shareId, current.data])

  const shareValue = useMemo(() => ({
    shareId,
    data: current.data,
    loading: current.loading,
    error: current.error,
    dataset,
    reload,
  }), [shareId, current.data, current.loading, current.error, dataset, reload])

  const datasetValue = useMemo(() => {
    if (!shareId) return ownDatasets
    const list = dataset ? [dataset] : []
    return {
      datasets: list,
      selectedDataset: dataset,
      selectedDatasetId: dataset?.id || "",
      setSelectedDatasetId: () => {},
      reloadDatasets: async () => list,
      loading: current.loading,
      error: current.error,
    }
  }, [shareId, ownDatasets, dataset, current.loading, current.error])

  return (
    <ShareContext.Provider value={shareValue}>
      <DatasetContext.Provider value={datasetValue}>
        {children}
      </DatasetContext.Provider>
    </ShareContext.Provider>
  )
}

export function useShare() {
  return useContext(ShareContext)
}

// 共有ダイヤのページは、読み込みが終わってから中身を出す
export function ShareGate({ children }) {
  const { shareId, loading, error, data } = useShare()
  const noun = eventIdOf(shareId) ? "運転会" : "共有ダイヤ"
  if (error) {
    return (
      <div className="ax-share-state">
        <h1>{noun}</h1>
        <p>{error}</p>
      </div>
    )
  }
  if (loading || !data) {
    return (
      <div className="ax-share-state">
        <h1>{noun}</h1>
        <p>読み込み中...</p>
      </div>
    )
  }
  return children
}

export default ShareContext
