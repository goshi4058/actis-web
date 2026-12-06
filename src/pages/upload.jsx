import {
  useMemo,
  useState
} from "react"

import {
  useNavigate
} from "react-router-dom"

import {
  useDataset
} from "../context/DatasetContext"

import {
  ref,
  update
} from "firebase/database"

import {
  onAuthStateChanged
} from "firebase/auth"

import {
  database,
  auth
} from "../firebase/config"

import parseOud2, { pickDiagram } from "../parser/oud2Parser"
import { clearDatasetCache, readDatasetNode, slimFiles } from "../data/datasetStore"


function getCurrentUser() {

  return new Promise(
    (
      resolve
    ) => {

      if (
        auth.currentUser
      ) {

        resolve(
          auth.currentUser
        )

        return

      }


      const unsubscribe =
        onAuthStateChanged(
          auth,
          user => {

            unsubscribe()

            resolve(
              user
            )

          }
        )

    }
  )

}

// アップロードの単位（ファイル × ダイヤ）を作る
function buildUnits(parsedFiles, selections) {
  const units = []
  parsedFiles.forEach((parsed, fileIndex) => {
    const diagrams = Array.isArray(parsed?.diagrams) ? parsed.diagrams : []
    if (diagrams.length <= 1) {
      units.push({ fileIndex, data: parsed, diaName: diagrams[0]?.name || "", diaIndex: diagrams[0]?.index ?? 0, multi: false })
      return
    }
    const selected = selections[fileIndex] || []
    diagrams
      .filter(diagram => selected.includes(diagram.index))
      .forEach(diagram => units.push({ fileIndex, data: pickDiagram(parsed, diagram.index), diaName: diagram.name || `ダイヤ${diagram.index + 1}`, diaIndex: diagram.index, multi: true }))
  })
  return units
}

function defaultSelection(parsed) {
  const diagrams = Array.isArray(parsed?.diagrams) ? parsed.diagrams : []
  const withTrains = diagrams.filter(diagram => (diagram.kudariCount || 0) + (diagram.noboriCount || 0) > 0)
  return (withTrains.length ? withTrains : diagrams).map(diagram => diagram.index)
}

// データセットの元のファイル名（名前変更しても変わらない）。複数ファイルなら並べ替えてまとめる
function fileKeyOf(files) {
  return (Array.isArray(files) ? files : [])
    .map(file => String(file?.fileName || "").trim())
    .filter(Boolean)
    .sort()
    .join("\n")
}

function formatDateTime(value) {
  if (!value) return ""
  const date = new Date(Number(value))
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
}

// 同じファイル名で取り込み済みのダイヤ（上書き先の候補）
// ダイヤを分けて取り込んだもの（groupId）はグループ単位で1つの候補にする
function findOverwriteCandidates(existing, parsedFiles, units) {
  if (!units.length) return []
  const multi = units.some(unit => unit.multi)
  if (multi && parsedFiles.length !== 1) return []
  const uploadKey = fileKeyOf(parsedFiles)
  if (!uploadKey) return []

  const candidates = []
  const groups = new Map()

  for (const dataset of existing) {
    if (dataset.isSample || fileKeyOf(dataset.files) !== uploadKey) continue
    if (dataset.groupId) {
      if (!groups.has(dataset.groupId)) groups.set(dataset.groupId, [])
      groups.get(dataset.groupId).push(dataset)
    }
    else if (!multi) {
      candidates.push({ key: dataset.id, kind: "dataset", datasets: [dataset] })
    }
  }

  for (const [groupId, members] of groups) {
    members.sort((a, b) => Number(a.groupOrder ?? a.diaIndex ?? 0) - Number(b.groupOrder ?? b.diaIndex ?? 0))
    // ダイヤ1つだけを取り込むときは、グループの中の同じダイヤ（ダイヤ名が同じもの）だけを候補にする
    if (!multi) {
      const diaName = units[0]?.diaName || ""
      const same = members.find(member => diaName && member.diaName === diaName)
      if (same) candidates.push({ key: same.id, kind: "dataset", datasets: [same] })
      continue
    }
    candidates.push({ key: groupId, kind: "group", groupId, datasets: members })
  }

  return candidates.sort((a, b) => {
    const at = Math.max(...a.datasets.map(d => Number(d.updatedAt || d.uploadedAt || 0)))
    const bt = Math.max(...b.datasets.map(d => Number(d.updatedAt || d.uploadedAt || 0)))
    return bt - at
  })
}

// 取り込むダイヤ（unit）を上書き先のデータセットに割り当てる
function planOverwrite(candidate, units, now) {
  if (candidate.kind === "dataset") {
    const target = candidate.datasets[0]
    return [{ datasetId: target.id, existing: target, units, meta: target.groupId ? { diaName: units[0]?.diaName || target.diaName || "", diaIndex: units[0]?.diaIndex ?? target.diaIndex ?? 0 } : {} }]
  }

  const used = new Set()
  const plan = []
  units.forEach((unit, order) => {
    const match =
      candidate.datasets.find(member => !used.has(member.id) && unit.diaName && member.diaName === unit.diaName) ||
      candidate.datasets.find(member => !used.has(member.id) && Number(member.diaIndex) === Number(unit.diaIndex))
    if (match) used.add(match.id)
    plan.push({
      datasetId: match ? match.id : `dataset_${now}_${order + 1}`,
      existing: match || null,
      units: [unit],
      meta: { diaName: unit.diaName, diaIndex: unit.diaIndex, groupId: candidate.groupId, groupOrder: order }
    })
  })
  return plan
}

// 上書きで行路から外れる列車（行路が参照している列車IDが新しいダイヤにない）
function missingRosterTrains(plan) {
  const missing = []
  for (const entry of plan) {
    if (!entry.existing) continue
    const ids = new Set()
    for (const unit of entry.units) {
      for (const direction of ["Kudari", "Nobori"]) {
        for (const train of unit.data?.trains?.[direction] || []) {
          if (train?.trainNo) ids.add(`${entry.datasetId}_${direction}_${train.trainNo}`)
        }
      }
    }
    for (const roster of Object.values(entry.existing.crewRosters || {})) {
      for (const item of Array.isArray(roster?.items) ? roster.items : []) {
        if (item?.type === "train" && item.trainId && !ids.has(item.trainId)) {
          missing.push({ roster: roster.name || "名称未設定", trainNo: item.trainNo || item.trainId })
        }
      }
    }
  }
  return missing
}

// 上書きしたダイヤの共有ページ（sharedDatasets/{shareId}）を新しい内容に差し替える
function buildShareRefresh(uid, shareId, entry, writes, now) {
  const trainPrefix = `users/${uid}/trains/`
  const linePrefix = `users/${uid}/lines/`
  const datasetPrefix = `users/${uid}/datasets/${entry.datasetId}/`
  const trains = {}
  const lines = {}
  const fields = {}

  Object.entries(writes).forEach(([path, value]) => {
    if (path.startsWith(trainPrefix) && value?.datasetId === entry.datasetId) trains[path.slice(trainPrefix.length)] = value
    else if (path.startsWith(linePrefix) && value?.datasetId === entry.datasetId) lines[path.slice(linePrefix.length)] = value
    else if (path.startsWith(datasetPrefix)) fields[path.slice(datasetPrefix.length)] = value
  })

  const publicDataset = {
    ...entry.existing,
    ...fields,
    shareId,
    sharedAt: now,
    ownerUid: uid,
    sourceDatasetId: entry.datasetId
  }
  delete publicDataset.id
  delete publicDataset.crewRosters
  delete publicDataset.rosterSettings

  return {
    [`sharedDatasets/${shareId}/dataset`]: publicDataset,
    [`sharedDatasets/${shareId}/trains`]: trains,
    [`sharedDatasets/${shareId}/lines`]: lines,
    [`sharedDatasets/${shareId}/crewRosters`]: entry.existing?.crewRosters || {}
  }
}

// 1つのデータセット分の書き込み内容を作る
// overwrite: 既存のデータセットに上書きするとき true。名前・作成日時・行路・共有などは残し、ダイヤの中身だけ入れ替える
function buildDatasetWrites(uid, datasetId, datasets, meta, now, overwrite = false) {
  const updates = {}
  let trainCount = 0

  for (const dataset of datasets) {
    for (const direction of ["Kudari", "Nobori"]) {
      for (const train of dataset?.trains?.[direction] || []) {
        if (!train?.trainNo) continue
        const trainId = `${datasetId}_${direction}_${train.trainNo}`
        const trainForFirebase = {
          ...train,
          trainId,
          datasetId,
          sourceFile: dataset.fileName,
          direction,
          unyo: train.unyo || null,
          operationSequence: train.operationSequence || null,
          operationLength: train.operationLength || null,
          nextTrainNo: train.nextTrain?.trainNo || train.nextTrainNo || null,
          previousTrainNo: train.previousTrain?.trainNo || train.previousTrainNo || null,
          operationTurnback: train.operationTurnback || null
        }
        // 循環参照防止
        delete trainForFirebase.nextTrain
        delete trainForFirebase.previousTrain
        updates[`users/${uid}/trains/${trainId}`] = trainForFirebase
        trainCount++
      }
    }

    const railwayName = dataset?.railwayName || dataset?.fileName || "路線"
    const lineKey = `${datasetId}_` + String(railwayName).replace(/[.#$/[\]]/g, "_")
    updates[`users/${uid}/lines/${lineKey}`] = {
      name: railwayName,
      fileName: dataset?.fileName || "",
      stations: Array.isArray(dataset?.stations) ? dataset.stations : [],
      railwayName: dataset?.railwayName || "",
      downAlias: dataset?.downAlias || "",
      upAlias: dataset?.upAlias || "",
      datasetId,
      updatedAt: now
    }
  }

  const content = {
    // 列車の一覧は users/{uid}/trains に入れるので、解析結果からは除く（ダイヤ一覧が重くならないように）
    files: slimFiles(datasets),
    fileCount: datasets.length,
    railwayName: datasets.map(dataset => dataset?.railwayName).filter(Boolean).join(" / "),
    kudariCount: datasets.reduce((sum, dataset) => sum + (dataset?.trains?.Kudari?.length || 0), 0),
    noboriCount: datasets.reduce((sum, dataset) => sum + (dataset?.trains?.Nobori?.length || 0), 0),
    ...meta,
    uploadedAt: now,
    updatedAt: now,
    uploadedBy: uid
  }

  if (overwrite) {
    // 項目ごとに書く（データセットの下の行路 crewRosters・名前 name・共有 shareId などは消さない）
    Object.entries(content).forEach(([key, value]) => {
      updates[`users/${uid}/datasets/${datasetId}/${key}`] = value
    })
    updates[`users/${uid}/datasets/${datasetId}/overwrittenAt`] = now
  }
  else {
    updates[`users/${uid}/datasets/${datasetId}`] = {
      name: datasets[0]?.fileName || datasets[0]?.railwayName || "名称未設定ダイヤ",
      ...content,
      createdAt: now
    }
  }

  return { updates, trainCount }
}


function Upload() {

  const navigate = useNavigate()

  const {
    datasets: existingDatasets,
    setSelectedDatasetId,
    reloadDatasets
  } = useDataset()

  const [
    files,
    setFiles
  ] =
    useState([])


  const [
    datasets,
    setDatasets
  ] =
    useState([])


  const [
    message,
    setMessage
  ] =
    useState("")


  const [
    uploading,
    setUploading
  ] =
    useState(false)


  // 複数のダイヤが入ったファイルで、取り込むダイヤ（ファイル番号 → ダイヤ番号の配列）
  const [
    selections,
    setSelections
  ] =
    useState({})

  const toggleDiagram = (fileIndex, diaIndex) => {
    setSelections(current => {
      const list = current[fileIndex] || []
      const next = list.includes(diaIndex) ? list.filter(value => value !== diaIndex) : [...list, diaIndex].sort((a, b) => a - b)
      return { ...current, [fileIndex]: next }
    })
  }

  const units = buildUnits(datasets, selections)

  // 保存先: "" は新しいダイヤとして追加。それ以外は上書きする候補の key
  const [
    target,
    setTarget
  ] =
    useState("")

  const candidates = useMemo(
    () => findOverwriteCandidates(existingDatasets, datasets, units),
    // units は datasets と selections から作られる
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [existingDatasets, datasets, selections]
  )

  const targetCandidate = candidates.find(candidate => candidate.key === target) || null

  const overwritePreview = useMemo(() => {
    if (!targetCandidate) return null
    const plan = planOverwrite(targetCandidate, units, 0)
    return {
      plan,
      missing: missingRosterTrains(plan),
      added: plan.filter(entry => !entry.existing).length,
      untouched: targetCandidate.datasets.filter(dataset => !plan.some(entry => entry.datasetId === dataset.id))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetCandidate, datasets, selections])


  // ========================================
  // OUD2読み込み
  // ========================================

  const handleFiles =
    async event => {

      const selectedFiles =
        Array.from(
          event.target.files || []
        )


      const oud2Files =
        selectedFiles.filter(
          file =>
            file.name
              .toLowerCase()
              .endsWith(".oud2")
        )


      if (
        oud2Files.length === 0
      ) {

        setFiles([])
        setDatasets([])
        setSelections({})

        setMessage(
          "OUD2ファイルを選択してください。"
        )

        return

      }


      setMessage(
        `${oud2Files.length}件のOUD2を解析中...`
      )


      const parsed = []


      for (
        const file of oud2Files
      ) {

        try {

          const text =
            await file.text()


          const data =
            parseOud2(
              text,
              file.name
            )


          parsed.push(
            data
          )

        }

        catch (
          error
        ) {

          console.error(
            `OUD2解析エラー: ${file.name}`,
            error
          )

        }

      }


      setFiles(
        oud2Files
      )

      setTarget("")


      setDatasets(
        parsed
      )

      setSelections(
        Object.fromEntries(
          parsed.map((data, index) => [index, defaultSelection(data)])
        )
      )


      setMessage(
        `${parsed.length}件のOUD2を読み込みました`
      )

    }


  // ========================================
  // Firebaseアップロード
  // ========================================

  const uploadToFirebase =
    async () => {

      if (
        datasets.length === 0
      ) {

        setMessage(
          "先にOUD2ファイルを選択してください。"
        )

        return

      }


      try {

        setUploading(
          true
        )

        setMessage(
          "Firebaseへアップロード中..."
        )


        const user =
          await getCurrentUser()


        if (
          !user
        ) {

          throw new Error(
            "ACTISアカウントにログインしてください。"
          )

        }


        const uid =
          user.uid


        if (
          units.length === 0
        ) {

          throw new Error(
            "取り込むダイヤを1つ以上選んでください。"
          )

        }


        const now =
          Date.now()

        const updates = {}

        let trainCount = 0

        let datasetId = ""

        // 同じファイル名のダイヤに上書き
        if (targetCandidate) {

          const plan =
            planOverwrite(targetCandidate, units, now)

          const label =
            targetCandidate.datasets.map(dataset => dataset.name || dataset.fileName).filter(Boolean)[0] || "ダイヤ"

          const missing =
            missingRosterTrains(plan)

          const ok = window.confirm(
            `「${label}」を、今回のファイルの内容で上書きします。元に戻すことはできません。` +
            (missing.length ? `\n\n行路で使っている列車のうち ${missing.length} 本が新しいダイヤにありません。その列車は行路に残りますが、時刻などは表示されなくなります。` : "") +
            "\n\nよろしいですか？"
          )

          if (!ok) {
            setMessage("上書きを取り消しました。")
            return
          }

          setMessage("上書きしています...")

          // 上書きするデータセットの古い列車・路線を消す（新しい内容を後から書くので、同じIDはそのまま置き換わる）
          const overwriteIds = new Set(plan.filter(entry => entry.existing).map(entry => entry.datasetId))

          // 上書きするダイヤの分だけを読む
          for (const overwriteId of overwriteIds) {
            const [oldTrains, oldLines] = await Promise.all([
              readDatasetNode(uid, "trains", overwriteId),
              readDatasetNode(uid, "lines", overwriteId)
            ])
            Object.keys(oldTrains).forEach(id => { updates[`users/${uid}/trains/${id}`] = null })
            Object.keys(oldLines).forEach(id => { updates[`users/${uid}/lines/${id}`] = null })
          }

          const writes = {}

          plan.forEach(entry => {
            const result = buildDatasetWrites(uid, entry.datasetId, entry.units.map(unit => unit.data), entry.meta, now, Boolean(entry.existing))
            Object.assign(writes, result.updates)
            trainCount += result.trainCount
            if (!datasetId) datasetId = entry.datasetId
          })

          Object.assign(updates, writes)

          await update(ref(database), updates)
          overwriteIds.forEach(id => clearDatasetCache(id))

          // 共有URLを発行済みのダイヤは、共有ページの中身も新しいダイヤにする
          let shareFailed = false

          for (const entry of plan) {
            const shareId = entry.existing?.shareId
            if (!shareId) continue
            try {
              await update(ref(database), buildShareRefresh(uid, shareId, entry, writes, now))
            }
            catch (shareError) {
              console.error("Shared dataset refresh error:", shareError)
              shareFailed = true
            }
          }

          setMessage(
            `上書き完了：${trainCount}列車` +
            (shareFailed ? "（共有URLの内容は更新できませんでした。ダイヤ管理から共有URLを再発行してください）" : "")
          )

          setSelectedDatasetId(datasetId)
          await reloadDatasets(datasetId)

          navigate(
            `/trains?dataset=${encodeURIComponent(datasetId)}`,
            { replace: true }
          )

          return

        }

        // ダイヤを分けない場合（どのファイルもダイヤが1つ）は、これまでどおり1つのデータセットにまとめる
        if (
          !units.some(unit => unit.multi)
        ) {

          datasetId = `dataset_${now}`

          const result =
            buildDatasetWrites(uid, datasetId, units.map(unit => unit.data), {}, now)

          Object.assign(updates, result.updates)
          trainCount += result.trainCount

        }
        else {

          // ダイヤごとに別のデータセットにし、同じ groupId で束ねる（画面上部のタブで切り替え）
          const groupId = `group_${now}`

          units.forEach((unit, order) => {

            const id = `dataset_${now}_${order + 1}`

            const result =
              buildDatasetWrites(uid, id, [unit.data], {
                diaName: unit.diaName,
                diaIndex: unit.diaIndex,
                groupId,
                groupOrder: order
              }, now)

            Object.assign(updates, result.updates)
            trainCount += result.trainCount

            if (!datasetId) datasetId = id

          })

        }


        await update(
          ref(database),
          updates
        )


        /*
         * ==================================
         * 完了
         * ==================================
         */

        setMessage(

          `アップロード完了：${trainCount}列車`

        )

        // 新しく作成したデータセットを全体の選択状態へ反映
        setSelectedDatasetId(datasetId)
        await reloadDatasets(datasetId)

        // そのデータセットの列車一覧へ自動移動
        navigate(
          `/trains?dataset=${encodeURIComponent(datasetId)}`,
          { replace: true }
        )

      }

      catch (
        error
      ) {

        console.error(
          "Firebase upload error:",
          error
        )


        setMessage(
          `アップロードに失敗しました：${error.message}`
        )

      }

      finally {

        setUploading(
          false
        )

      }

    }


  return (

    <div>

      <h1>
        OUD2アップロード
      </h1>


      <div>

        <input
          type="file"
          accept=".oud2"
          multiple
          onChange={
            handleFiles
          }
          disabled={
            uploading
          }
        />

      </div>


      {files.length > 0 && (

        <div>

          <p>
            読み込みファイル：
            {files.length}
            件
          </p>


          {datasets.map(
            (
              data,
              index
            ) => (

              <div
                key={
                  index
                }

                style={{
                  marginTop:
                    "10px",

                  padding:
                    "10px",

                  border:
                    "1px solid #ccc",

                  background:
                    "#fff"
                }}
              >

                <h3>
                  {
                    data.fileName ||
                    "OUD2"
                  }
                </h3>


                <p>
                  路線名：
                  {
                    data.railwayName ||
                    "不明"
                  }
                </p>


                <p>
                  駅数：
                  {
                    data.stations?.length ||
                    0
                  }
                </p>


                <p>
                  下り：
                  {
                    data.trains?.Kudari?.length ||
                    0
                  }
                </p>


                <p>
                  上り：
                  {
                    data.trains?.Nobori?.length ||
                    0
                  }
                </p>


                {(data.diagrams?.length || 0) > 1 && (

                  <fieldset className="ax-dia-pick">

                    <legend>
                      このファイルにはダイヤが{data.diagrams.length}つあります。取り込むダイヤを選んでください
                    </legend>

                    {data.diagrams.map(diagram => {

                      const count =
                        (diagram.kudariCount || 0) +
                        (diagram.noboriCount || 0)

                      return (
                        <label key={diagram.index}>
                          <input
                            type="checkbox"
                            checked={(selections[index] || []).includes(diagram.index)}
                            onChange={() => toggleDiagram(index, diagram.index)}
                            disabled={uploading}
                          />
                          <span>
                            {diagram.name || `ダイヤ${diagram.index + 1}`}
                          </span>
                          <small>
                            {count > 0
                              ? `列車 ${count}本（下り ${diagram.kudariCount || 0}・上り ${diagram.noboriCount || 0}）`
                              : "列車番号のある列車がありません"}
                          </small>
                        </label>
                      )

                    })}

                    <p className="ax-dia-pick-note">
                      {(selections[index] || []).length >= 2
                        ? "選んだダイヤはそれぞれ別に保存され、画面上部のタブで切り替えられます。"
                        : (selections[index] || []).length === 0
                          ? "ダイヤが選ばれていません。"
                          : "選んだダイヤだけを取り込みます。"}
                    </p>

                  </fieldset>

                )}

              </div>

            )
          )}

        </div>

      )}


      {candidates.length > 0 && (

        <fieldset className="ax-overwrite">

          <legend>
            同じファイル名のダイヤがあります
          </legend>

          <label>
            <input
              type="radio"
              name="upload-target"
              checked={!targetCandidate}
              onChange={() => setTarget("")}
              disabled={uploading}
            />
            <span>
              <b>新しいダイヤとして追加</b>
              <small>今あるダイヤはそのまま残ります</small>
            </span>
          </label>

          {candidates.map(candidate => {

            const first = candidate.datasets[0] || {}

            const name =
              first.name || first.fileName || "名称未設定ダイヤ"

            const detail = candidate.kind === "group"
              ? `ダイヤ ${candidate.datasets.length}つ（${candidate.datasets.map(dataset => dataset.diaName || "ダイヤ").join("・")}）`
              : first.diaName || ""

            const updated =
              formatDateTime(Math.max(...candidate.datasets.map(dataset => Number(dataset.updatedAt || dataset.uploadedAt || 0))))

            const rosterCount =
              candidate.datasets.reduce((sum, dataset) => sum + Object.keys(dataset.crewRosters || {}).length, 0)

            return (
              <label key={candidate.key}>
                <input
                  type="radio"
                  name="upload-target"
                  checked={target === candidate.key}
                  onChange={() => setTarget(candidate.key)}
                  disabled={uploading}
                />
                <span>
                  <b>「{name}」に上書き</b>
                  <small>
                    {[detail, updated && `最終更新 ${updated}`, rosterCount > 0 && `行路 ${rosterCount}件`, candidate.datasets.some(dataset => dataset.shareId) && "共有中"]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
              </label>
            )

          })}

          {overwritePreview && (
            <>
              <p className="ax-overwrite-note">
                名前・行路・共有URLはそのまま残り、列車と路線だけが新しいファイルの内容に置き換わります。共有URLを発行していれば、共有ページも新しい内容になります。
                {overwritePreview.added > 0 && ` 新しく増えたダイヤ ${overwritePreview.added}つは、同じグループに追加します。`}
                {overwritePreview.untouched.length > 0 && ` 今回選ばなかったダイヤ（${overwritePreview.untouched.map(dataset => dataset.diaName || dataset.name).join("・")}）はそのまま残ります。`}
              </p>
              {overwritePreview.missing.length > 0 && (
                <p className="ax-overwrite-warn">
                  行路で使っている列車のうち {overwritePreview.missing.length} 本が新しいファイルにありません
                  （{[...new Set(overwritePreview.missing.map(item => item.trainNo))].slice(0, 8).join("、")}{overwritePreview.missing.length > 8 ? " など" : ""}）。
                  行路には残りますが、時刻などは表示されなくなります。
                </p>
              )}
            </>
          )}

        </fieldset>

      )}


      <button
        type="button"
        onClick={
          uploadToFirebase
        }
        disabled={
          uploading ||
          datasets.length === 0 ||
          units.length === 0
        }
      >

        {
          uploading
            ? "アップロード中..."
            : targetCandidate
              ? "上書きしてアップロード"
              : "Firebaseへアップロード"
        }

      </button>


      {message && (

        <p>
          {message}
        </p>

      )}

    </div>

  )

}


export default Upload
