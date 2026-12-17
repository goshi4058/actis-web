import {
  useEffect,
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
  onAuthStateChanged
} from "firebase/auth"

import {
  auth
} from "../firebase/config"

import parseOud2 from "../parser/oud2Parser"
import { buildUnits, defaultSelection, findOverwriteCandidates, missingRosterTrains, overwriteDiff, planOverwrite, saveUnits } from "../utils/datasetUpload"
import { checkParsed } from "../checker/oud2Checker"
import CheckerReport from "../components/checker/CheckerReport"
import OverwriteDiff from "../components/dataset/OverwriteDiff"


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

function formatDateTime(value) {
  if (!value) return ""
  const date = new Date(Number(value))
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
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


  // ファイルごとのチェック結果（アップロードは止めない。困るところを先に見せる）
  const checks = useMemo(
    () => datasets.map(data => checkParsed(data)),
    [datasets]
  )

  // 上書きするときの差分（追加・削除・変わった列車）
  const [diff, setDiff] = useState(null)

  useEffect(() => {
    if (!overwritePreview) {
      setDiff(null)
      return undefined
    }
    let cancelled = false
    setDiff({ loading: true })
    getCurrentUser()
      .then(user => (user ? overwriteDiff(user.uid, overwritePreview.plan) : []))
      .then(result => { if (!cancelled) setDiff({ entries: result }) })
      .catch(error => { if (!cancelled) setDiff({ error: error.message || "差分を読み込めませんでした" }) })
    return () => { cancelled = true }
  }, [overwritePreview])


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


        // 同じファイル名のダイヤに上書き
        if (targetCandidate) {

          const plan =
            planOverwrite(targetCandidate, units, 0)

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

          const result =
            await saveUnits({ uid, units, candidate: targetCandidate })

          setMessage(
            `上書き完了：${result.trainCount}列車` +
            (result.shareFailed ? "（共有URLの内容は更新できませんでした。ダイヤ管理から共有URLを再発行してください）" : "")
          )

          setSelectedDatasetId(result.datasetId)
          await reloadDatasets(result.datasetId)

          navigate(
            `/trains?dataset=${encodeURIComponent(result.datasetId)}`,
            { replace: true }
          )

          return

        }

        const result =
          await saveUnits({ uid, units })

        const trainCount = result.trainCount

        const datasetId = result.datasetId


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

                <CheckerReport result={checks[index]} />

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
              <OverwriteDiff diff={diff} />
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
