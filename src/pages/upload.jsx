import {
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

// 1つのデータセット分の書き込み内容を作る
function buildDatasetWrites(uid, datasetId, datasets, meta, now) {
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

  updates[`users/${uid}/datasets/${datasetId}`] = {
    name: datasets[0]?.fileName || datasets[0]?.railwayName || "名称未設定ダイヤ",
    files: datasets,
    fileCount: datasets.length,
    railwayName: datasets.map(dataset => dataset?.railwayName).filter(Boolean).join(" / "),
    kudariCount: datasets.reduce((sum, dataset) => sum + (dataset?.trains?.Kudari?.length || 0), 0),
    noboriCount: datasets.reduce((sum, dataset) => sum + (dataset?.trains?.Nobori?.length || 0), 0),
    ...meta,
    uploadedAt: now,
    createdAt: now,
    updatedAt: now,
    uploadedBy: uid
  }

  return { updates, trainCount }
}


function Upload() {

  const navigate = useNavigate()

  const {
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
