// TrACTIS 手順5: 確認して書き出す（ACTIS へのアップロード・設定ファイル）

import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { auth } from "../../../firebase/config"
import { useDataset } from "../../../context/DatasetContext"
import { TRACK_KIND } from "../../../tractis/trackProposal.js"
import { trainsOf } from "../../../tractis/trainModel.js"
import { buildUploadUnits } from "../../../tractis/exportToActis.js"
import { findOverwriteCandidates, missingRosterTrains, overwriteDiff, planOverwrite, saveUnits } from "../../../utils/datasetUpload"
import { checkParsed } from "../../../checker/oud2Checker"
import CheckerReport from "../../../components/checker/CheckerReport"
import OverwriteDiff from "../../../components/dataset/OverwriteDiff"

function diaSummary({ model, dia, work, stations, analysis }) {
  const trains = trainsOf(model, dia)
  const seconds = work.seconds?.[dia] || {}
  const assign = work.assign?.[dia] || {}
  const ops = work.ops?.[dia] || []
  const inOps = new Set(ops.flatMap(op => op.items.filter(item => item.t === "r").map(item => item.key)))
  let unassigned = 0
  trains.forEach(train => {
    train.points.forEach(point => {
      if (point.isPass) return
      if (!stations[point.station]?.tracks?.[assign[train.key]?.[point.station]]) unassigned++
    })
  })
  const result = analysis?.[dia]
  const conflicts = (result?.conflicts || []).filter(item => stations[item.station]?.tracks?.[item.track]?.kind !== TRACK_KIND.stabling).length
  return {
    trains: trains.length,
    withSeconds: Object.keys(seconds).length,
    unassigned,
    ops: ops.length,
    shunts: ops.reduce((sum, op) => sum + op.items.filter(item => item.t === "x").length, 0),
    noOp: trains.filter(train => !inOps.has(train.key)).length,
    noNumber: trains.filter(train => !train.trainNo).length,
    problems: conflicts + (result?.issues?.length || 0) + (result?.dirWarnings?.length || 0),
  }
}

export default function ExportStep({ file, model, stations, work, analysis, onExportSettings, onGoto }) {
  const navigate = useNavigate()
  const { datasets: existing, setSelectedDatasetId, reloadDatasets } = useDataset()
  const diagrams = file.summary.diagrams
  const [picked, setPicked] = useState(() => diagrams.filter(diagram => diagram.trainCount > 0).map(diagram => diagram.index))
  const [target, setTarget] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [done, setDone] = useState(null)
  const [diff, setDiff] = useState(null)
  const user = auth.currentUser

  const summaries = useMemo(
    () => Object.fromEntries(diagrams.map(diagram => [diagram.index, diaSummary({ model, dia: diagram.index, work, stations, analysis })])),
    [diagrams, model, work, stations, analysis]
  )

  const built = useMemo(
    () => buildUploadUnits({ file, model, stations, work, diaIndexes: picked }),
    [file, model, stations, work, picked]
  )
  const check = useMemo(() => checkParsed(built.supplemented), [built])

  // 上書き先の候補（前に TrACTIS から同じ .oud を上げたダイヤ）
  const candidates = useMemo(
    () => findOverwriteCandidates(existing || [], [{ fileName: file.fileName }], built.units),
    [existing, file.fileName, built.units]
  )
  const candidate = candidates.find(item => item.key === target) || null
  const plan = useMemo(() => (candidate ? planOverwrite(candidate, built.units, 0) : null), [candidate, built.units])
  const missing = plan ? missingRosterTrains(plan) : []

  useEffect(() => {
    if (!plan || !user) {
      setDiff(null)
      return undefined
    }
    let cancelled = false
    setDiff({ loading: true })
    overwriteDiff(user.uid, plan)
      .then(entries => { if (!cancelled) setDiff({ entries }) })
      .catch(error => { if (!cancelled) setDiff({ error: error.message }) })
    return () => { cancelled = true }
  }, [plan, user])

  const toggle = index => setPicked(list => (list.includes(index) ? list.filter(value => value !== index) : [...list, index].sort((a, b) => a - b)))

  const upload = async () => {
    if (!user) {
      setMessage("ACTIS にサインインしてください。")
      return
    }
    if (candidate) {
      const ok = window.confirm(
        `「${candidate.datasets[0]?.name || file.fileName}」を、TrACTIS で補った内容で上書きします。元に戻すことはできません。` +
        (missing.length ? `\n\n行路で使っている列車のうち ${missing.length} 本が新しいダイヤにありません。` : "") +
        "\n\nよろしいですか？"
      )
      if (!ok) return
    }
    setBusy(true)
    setMessage(candidate ? "上書きしています…" : "アップロードしています…")
    try {
      const result = await saveUnits({ uid: user.uid, units: built.units, candidate })
      setDone(result)
      setMessage(`${candidate ? "上書き" : "アップロード"}しました（列車 ${result.trainCount} 本）${result.shareFailed ? "。共有URLの内容は更新できませんでした" : ""}`)
      setSelectedDatasetId(result.datasetId)
      await reloadDatasets(result.datasetId)
    } catch (error) {
      console.error("TrACTIS upload error:", error)
      setMessage(`アップロードできませんでした：${error.message}`)
    } finally {
      setBusy(false)
    }
  }

  const confirmed = stations.filter(station => station.status === "confirmed").length
  const totalNoNumber = picked.reduce((sum, dia) => sum + (summaries[dia]?.noNumber || 0), 0)

  return (
    <main className="tr-work tr-export">
      <section className="tr-card tr-work-main tr-panel">
        <div className="tr-list-head">
          <div>
            <h2>確認して書き出す</h2>
            <p className="tr-sub">補った内容を確かめて、ACTIS にアップロードします。設定ファイルに書き出しておけば、次に .oud を直したときも同じ内容を当て直せます。</p>
          </div>
        </div>

        <div className="tr-export-grid">
          <div className="tr-export-item">
            <span className="tr-sub">駅の配線</span>
            <b>{confirmed} / {stations.length} 駅 確認済み</b>
            {confirmed < stations.length && <button type="button" className="tr-link" onClick={() => onGoto("stations")}>駅の配線へ</button>}
          </div>
          <div className="tr-export-item">
            <span className="tr-sub">番線（ホーム・留置線）</span>
            <b>{stations.reduce((sum, station) => sum + station.tracks.filter(track => track.kind !== TRACK_KIND.stabling).length, 0)} 線 · 留置線 {stations.reduce((sum, station) => sum + station.tracks.filter(track => track.kind === TRACK_KIND.stabling).length, 0)} 線</b>
          </div>
        </div>

        <table className="tr-table tr-export-table">
          <thead>
            <tr><th>上げる</th><th>ダイヤ</th><th>列車</th><th>秒を調整</th><th>番線なし</th><th>運用</th><th>入換</th><th>運用なし</th><th>確認が必要</th></tr>
          </thead>
          <tbody>
            {diagrams.map(diagram => {
              const summary = summaries[diagram.index]
              return (
                <tr key={diagram.index}>
                  <td><input type="checkbox" checked={picked.includes(diagram.index)} onChange={() => toggle(diagram.index)} disabled={diagrams.length === 1 || busy} aria-label={`${diagram.name} を上げる`} /></td>
                  <td><b>{diagram.name}</b></td>
                  <td>{summary.trains}</td>
                  <td>{summary.withSeconds}</td>
                  <td className={summary.unassigned ? "tr-warn-text" : ""}>{summary.unassigned}</td>
                  <td>{summary.ops}</td>
                  <td>{summary.shunts}</td>
                  <td className={summary.noOp ? "tr-warn-text" : ""}>{summary.noOp}</td>
                  <td>
                    {summary.problems
                      ? <button type="button" className="tr-link tr-warn-text" onClick={() => onGoto("operations")}>{summary.problems} 件</button>
                      : "なし"}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {totalNoNumber > 0 && <p className="tr-note">列車番号のない列車 {totalNoNumber} 本は ACTIS には取り込まれません（ACTIS は列車番号で列車を見分けるため）。</p>}

        <CheckerReport result={check} title="補ったあとのダイヤのチェック" />
      </section>

      <aside className="tr-work-side">
        <section className="tr-card tr-panel">
          <h2>ACTIS にアップロード</h2>
          {!user && <p className="tr-note">ACTIS にアップロードするにはサインインが必要です。<Link to="/login">サインインする</Link>（ここまでの作業はこのブラウザに残ります）</p>}
          <label className="tr-radio">
            <input type="radio" name="tr-target" checked={!candidate} onChange={() => setTarget("")} disabled={busy} />
            <span><b>新しいダイヤとして追加</b><small className="tr-sub">今あるダイヤはそのまま残ります</small></span>
          </label>
          {candidates.map(item => (
            <label className="tr-radio" key={item.key}>
              <input type="radio" name="tr-target" checked={target === item.key} onChange={() => setTarget(item.key)} disabled={busy} />
              <span>
                <b>「{item.datasets[0]?.name || file.fileName}」に上書き</b>
                <small className="tr-sub">
                  {[item.kind === "group" ? `ダイヤ ${item.datasets.length}つ` : item.datasets[0]?.diaName, Object.keys(item.datasets[0]?.crewRosters || {}).length ? `行路 ${Object.keys(item.datasets[0].crewRosters).length}件` : "", item.datasets.some(dataset => dataset.shareId) ? "共有中" : ""].filter(Boolean).join(" · ")}
                </small>
              </span>
            </label>
          ))}
          {candidate && (
            <>
              <p className="tr-sub">名前・行路・共有URLはそのままで、列車と路線だけが入れ替わります。</p>
              {missing.length > 0 && <p className="tr-note">行路で使っている列車のうち {missing.length} 本が新しいダイヤにありません。</p>}
              <OverwriteDiff diff={diff} />
            </>
          )}
          <div className="tr-actions">
            <button type="button" className="tr-btn pri" onClick={upload} disabled={busy || !user || !picked.length}>
              {busy ? "アップロード中…" : candidate ? "上書きしてアップロード" : "ACTIS にアップロード"}
            </button>
          </div>
          {message && <p className={done ? "tr-ok-text" : "tr-sub"} role="status">{message}</p>}
          {done && (
            <div className="tr-actions">
              <button type="button" className="tr-btn" onClick={() => navigate(`/trains?dataset=${encodeURIComponent(done.datasetId)}`)}>ACTIS の運用一覧を開く →</button>
            </div>
          )}
        </section>

        <section className="tr-card tr-panel">
          <h2>設定ファイル</h2>
          <p className="tr-sub">駅の配線・秒・番線・運用を .actis.json に書き出します。サインインは要りません。次に .oud と一緒に読み込むと、同じ内容を当て直せます。</p>
          <div className="tr-actions">
            <button type="button" className="tr-btn" onClick={onExportSettings}>設定ファイルを書き出す</button>
          </div>
        </section>
      </aside>
    </main>
  )
}
