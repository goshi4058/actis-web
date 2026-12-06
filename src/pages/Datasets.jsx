import {
  useEffect,
  useState
} from "react"

import {
  ref,
  get,
  update
} from "firebase/database"

import {
  useNavigate
} from "react-router-dom"

import {
  auth,
  database
} from "../firebase/config"

import {
  useDataset
} from "../context/DatasetContext"



function formatDate(value) {

  if (!value) {
    return "—"
  }

  const date =
    new Date(value)

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return "—"
  }

  return date.toLocaleString(
    "ja-JP",
    {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }
  )
}


function Datasets() {

  const {
    selectedDatasetId,
    setSelectedDatasetId,
    reloadDatasets
  } = useDataset()

  const navigate =
    useNavigate()

  const [
    datasets,
    setDatasets
  ] =
    useState([])

  const [
    loading,
    setLoading
  ] =
    useState(true)

  const [
    error,
    setError
  ] =
    useState("")

  const [
    editingId,
    setEditingId
  ] =
    useState("")

  const [
    editingName,
    setEditingName
  ] =
    useState("")

  const [
    saving,
    setSaving
  ] =
    useState(false)

  const loadDatasets =
    async () => {

      try {

        setLoading(true)
        setError("")

        const user =
          auth.currentUser

        if (!user) {

          setError(
            "Discordでログインしてください。"
          )

          return
        }

        const snapshot =
          await get(
            ref(
              database,
              `users/${user.uid}/datasets`
            )
          )

        if (
          !snapshot.exists()
        ) {

          setDatasets([])

          return
        }

        const data =
          snapshot.val()

        const list =
          Object.entries(
            data
          )
            .map(
              (
                [id, dataset]
              ) => ({

                id,

                ...dataset

              })
            )
            .sort(
              (
                a,
                b
              ) =>
                Number(
                  b.createdAt ||
                  0
                ) -
                Number(
                  a.createdAt ||
                  0
                )
            )

        setDatasets(
          list
        )

      }

      catch (err) {

        console.error(
          "Dataset load error:",
          err
        )

        setError(
          "データセットを取得できませんでした。"
        )

      }

      finally {

        setLoading(false)

      }

    }


  useEffect(() => {

    loadDatasets()

  }, [])


  const startEdit = (
    dataset
  ) => {

    setEditingId(
      dataset.id
    )

    setEditingName(
      dataset.name ||
      dataset.files?.[0]?.fileName ||
      ""
    )

  }


  const cancelEdit = () => {

    setEditingId("")
    setEditingName("")

  }


  const saveName =
    async (
      datasetId
    ) => {

      const user =
        auth.currentUser

      if (!user) {

        setError(
          "Discordでログインしてください。"
        )

        return
      }

      const name =
        String(
          editingName || ""
        ).trim()

      if (!name) {

        setError(
          "ダイヤ名を入力してください。"
        )

        return
      }

      try {

        setSaving(true)
        setError("")

        await update(
          ref(
            database,
            `users/${user.uid}/datasets/${datasetId}`
          ),
          {
            name,
            updatedAt:
              Date.now()
          }
        )

        setDatasets(
          current =>
            current.map(
              dataset =>
                dataset.id ===
                  datasetId
                  ? {
                      ...dataset,
                      name,
                      updatedAt:
                        Date.now()
                    }
                  : dataset
            )
        )

        cancelEdit()

      }

      catch (err) {

        console.error(
          "Dataset rename error:",
          err
        )

        setError(
          `名前変更に失敗しました: ${err.message}`
        )

      }

      finally {

        setSaving(false)

      }

    }


  // ========================================
  // 共有URL発行
  // ========================================

  const shareDataset = async (dataset) => {
    const user = auth.currentUser

    if (!user) {
      setError("ACTISアカウントにログインしてください。")
      return
    }

    try {
      setSaving(true)
      setError("")

      const shareId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID().replace(/-/g, "")
          : `${Date.now()}_${Math.random().toString(36).slice(2)}`

      const root = `users/${user.uid}`
      const trainsSnapshot = await get(ref(database, `${root}/trains`))
      const linesSnapshot = await get(ref(database, `${root}/lines`))
      const crewRostersSnapshot = await get(
        ref(database, `${root}/datasets/${dataset.id}/crewRosters`)
      )

      const trains = {}
      const lines = {}
      const crewRosters = {}

      if (trainsSnapshot.exists()) {
        Object.entries(trainsSnapshot.val()).forEach(([id, train]) => {
          if (train?.datasetId === dataset.id) trains[id] = train
        })
      }

      if (linesSnapshot.exists()) {
        Object.entries(linesSnapshot.val()).forEach(([id, line]) => {
          if (line?.datasetId === dataset.id) lines[id] = line
        })
      }

      if (crewRostersSnapshot.exists()) {
        Object.assign(crewRosters, crewRostersSnapshot.val() || {})
      }

      const publicDataset = {
        ...dataset,
        shareId,
        sharedAt: Date.now(),
        ownerUid: user.uid,
        // 共有ページで列車・路線の datasetId と突き合わせるため
        sourceDatasetId: dataset.id
      }
      delete publicDataset.id

      const updates = {
        [`sharedDatasets/${shareId}/dataset`]: publicDataset,
        [`sharedDatasets/${shareId}/trains`]: trains,
        [`sharedDatasets/${shareId}/lines`]: lines,
        [`sharedDatasets/${shareId}/crewRosters`]: crewRosters,
        [`users/${user.uid}/datasets/${dataset.id}/shareId`]: shareId
      }
      await update(ref(database), updates)

      // 再発行のときは前のURLの公開をやめる（失敗しても新しいURLの発行は済んでいる）
      if (dataset.shareId && dataset.shareId !== shareId) {
        await removeSharedCopy(dataset.shareId)
      }

      const url = `${window.location.origin}/share/${shareId}`
      try { await navigator.clipboard?.writeText(url) } catch {}
      window.prompt("共有URL（コピー済み）", url)

      setDatasets(current =>
        current.map(item => item.id === dataset.id ? { ...item, shareId } : item)
      )
    } catch (err) {
      console.error("Dataset share error:", err)
      setError(`共有URLの発行に失敗しました: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }


  // ========================================
  // 削除
  // ========================================

  // 共有ページ（sharedDatasets）を消す。古い共有は持ち主の項目の場所が違い、ルールによっては
  // 消せないことがあるので、ほかの保存処理とは別に行い、失敗してもそこで止めない
  const removeSharedCopy = async (shareId) => {
    if (!shareId) return true
    try {
      await update(ref(database), { [`sharedDatasets/${shareId}`]: null })
      return true
    } catch (err) {
      console.error("Shared dataset remove error:", err)
      return false
    }
  }

  // 共有の停止（共有URLを無効にする）
  const stopSharing = async (dataset) => {
    const user = auth.currentUser
    if (!user || !dataset.shareId) return
    const confirmed = window.confirm(
      "このダイヤの共有を停止しますか？\n\n共有URLを開いても表示されなくなります。もう一度共有するときは、新しいURLが発行されます。"
    )
    if (!confirmed) return
    try {
      setSaving(true)
      setError("")
      await update(ref(database), {
        [`sharedDatasets/${dataset.shareId}`]: null,
        [`users/${user.uid}/datasets/${dataset.id}/shareId`]: null
      })
      setDatasets(current =>
        current.map(item => {
          if (item.id !== dataset.id) return item
          const next = { ...item }
          delete next.shareId
          return next
        })
      )
    } catch (err) {
      console.error("Dataset unshare error:", err)
      setError(`共有の停止に失敗しました: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteDataset =
    async (
      dataset
    ) => {

      const user =
        auth.currentUser

      if (!user) {

        setError(
          "Discordでログインしてください。"
        )

        return

      }

      const name =
        (dataset.name ||
        dataset.files?.[0]?.fileName ||
        "名称未設定ダイヤ") +
        (dataset.diaName ? `（${dataset.diaName}）` : "")

      const confirmed =
        window.confirm(
          `「${name}」を削除しますか？\n\nこのダイヤに属する列車データもすべて削除されます。\nこの操作は元に戻せません。`
        )

      if (!confirmed) {
        return
      }

      try {

        setSaving(true)
        setError("")

        const root =
          `users/${user.uid}`

        const updates = {}

        updates[
          `${root}/datasets/${dataset.id}`
        ] = null

        const trainsSnapshot =
          await get(
            ref(
              database,
              `${root}/trains`
            )
          )

        if (
          trainsSnapshot.exists()
        ) {

          const trains =
            trainsSnapshot.val()

          Object.entries(
            trains
          ).forEach(
            (
              [
                trainId,
                train
              ]
            ) => {

              if (
                train?.datasetId ===
                dataset.id
              ) {

                updates[
                  `${root}/trains/${trainId}`
                ] = null

              }

            }
          )

        }

        const linesSnapshot =
          await get(
            ref(
              database,
              `${root}/lines`
            )
          )

        if (linesSnapshot.exists()) {

          const lines =
            linesSnapshot.val()

          Object.entries(lines).forEach(
            ([lineId, line]) => {

              if (
                line?.datasetId ===
                dataset.id
              ) {

                updates[
                  `${root}/lines/${lineId}`
                ] = null

              }

            }
          )

        }

        await update(
          ref(
            database
          ),
          updates
        )

        // 共有URLを発行していたら公開もやめる（失敗してもダイヤの削除は済んでいる）
        if (dataset.shareId) {
          await removeSharedCopy(dataset.shareId)
        }

        setDatasets(
          current =>
            current.filter(
              item =>
                item.id !==
                dataset.id
            )
        )

        if (
          selectedDatasetId === dataset.id
        ) {

          await reloadDatasets()

        }

        else {

          await reloadDatasets(
            selectedDatasetId
          )

        }

      }

      catch (err) {

        console.error(
          "Dataset delete error:",
          err
        )

        setError(
          `ダイヤの削除に失敗しました: ${err.message}`
        )

      }

      finally {

        setSaving(false)

      }

    }


  if (loading) {

    return (
      <div>
        <h1>ダイヤ一覧</h1>
        <p>読み込み中...</p>
      </div>
    )

  }


  return (

    <div
      className="datasets-page"
    >


      <div
        className="datasets-header"
      >

        <div>

          <h1>
            ダイヤ一覧
          </h1>

          <p>
            アップロードしたOUD2データを管理できます。
          </p>

        </div>

        <button
          type="button"
          onClick={() =>
            navigate(
              "/upload"
            )
          }
          disabled={
            saving
          }
        >
          OUD2を追加
        </button>

      </div>

      {error && (
        <div
          className="dataset-error"
        >
          {error}
        </div>
      )}

      {datasets.length === 0 ? (

        <div
          className="datasets-empty"
        >
          <p>
            まだダイヤデータがありません。
          </p>

          <button
            type="button"
            onClick={() =>
              navigate(
                "/upload"
              )
            }
          >
            OUD2をアップロード
          </button>

        </div>

      ) : (

        <div
          className="dataset-list"
        >

          {datasets.map(
            dataset => {

              const files =
                Array.isArray(
                  dataset.files
                )
                  ? dataset.files
                  : []

              const firstFile =
                files[0] || {}

              const isEditing =
                editingId ===
                dataset.id

              return (

                <div
                  key={
                    dataset.id
                  }
                  className="dataset-card"
                >

                  {isEditing ? (

                    <div
                      className="dataset-edit-area"
                    >

                      <input
                        type="text"
                        value={
                          editingName
                        }
                        onChange={event =>
                          setEditingName(
                            event.target.value
                          )
                        }
                        disabled={
                          saving
                        }
                        autoFocus
                      />

                      <div
                        className="dataset-edit-buttons"
                      >

                        <button
                          type="button"
                          onClick={() =>
                            saveName(
                              dataset.id
                            )
                          }
                          disabled={
                            saving
                          }
                        >
                          保存
                        </button>

                        <button
                          type="button"
                          onClick={
                            cancelEdit
                          }
                          disabled={
                            saving
                          }
                        >
                          キャンセル
                        </button>

                      </div>

                    </div>

                  ) : (

                    <>

                      <button
                        type="button"
                        className="dataset-card-main"
                        onClick={() => {
                          setSelectedDatasetId(
                            dataset.id
                          )

                          navigate(
                            `/trains?dataset=${encodeURIComponent(
                              dataset.id
                            )}`
                          )
                        }}
                        disabled={
                          saving
                        }
                      >

                        <h2>
                          {dataset.name ||
                            firstFile.fileName ||
                            "名称未設定ダイヤ"}
                          {dataset.diaName && (
                            <small className="dataset-card-dia">
                              {` · ${dataset.diaName}`}
                            </small>
                          )}
                        </h2>

                        <p>
                          {dataset.railwayName ||
                            firstFile.railwayName ||
                            "路線名未設定"}
                        </p>

                        <div
                          className="dataset-card-info"
                        >
                          <span>
                            {formatDate(
                              dataset.updatedAt ||
                              dataset.createdAt
                            )}
                          </span>

                          <span>
                            {dataset.fileCount ??
                              files.length}
                            {" ファイル"}
                          </span>

                          <span>
                            下り{" "}
                            {dataset.kudariCount ??
                              0}
                          </span>

                          <span>
                            上り{" "}
                            {dataset.noboriCount ??
                              0}
                          </span>

                        </div>

                      </button>

                      <div
                        className="dataset-card-actions"
                      >

                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/trains?dataset=${encodeURIComponent(
                                dataset.id
                              )}`
                            )
                          }
                          disabled={
                            saving
                          }
                        >
                          開く
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            startEdit(
                              dataset
                            )
                          }
                          disabled={
                            saving
                          }
                        >
                          名前変更
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            shareDataset(
                              dataset
                            )
                          }
                          disabled={
                            saving
                          }
                        >
                          {dataset.shareId ? "共有URL再発行" : "共有URL"}
                        </button>

                        {dataset.shareId && (
                          <button
                            type="button"
                            onClick={() => stopSharing(dataset)}
                            disabled={saving}
                          >
                            共有を停止
                          </button>
                        )}

                        <button
                          type="button"
                          className="dataset-delete-button"
                          onClick={() =>
                            deleteDataset(
                              dataset
                            )
                          }
                          disabled={
                            saving
                          }
                        >
                          削除
                        </button>

                      </div>

                    </>

                  )}

                </div>

              )
            }
          )}

        </div>

      )}

    </div>

  )

}

export default Datasets