// TrACTIS 本体（テスト版・管理者のみ）
// いま動くのは「1. 読み込み」と「3. 駅の配線」。ほかの手順は画面に並べるだけ（未実装）。
// 作業はすべてブラウザの中だけで行い、サーバーには何も送らない。

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { readOudBuffer } from "../../tractis/readOudFile.js"
import { proposeStations, sameTracks, formatSec, TRACK_KIND, TRACK_DIR } from "../../tractis/trackProposal.js"
import { buildSettings, downloadSettings, parseSettingsText, applySettings, settingsFileName } from "../../tractis/settingsFile.js"
import { draftId, saveDraft, loadDraft, listDrafts, deleteDraft } from "../../tractis/draftStore.js"
import "./TractisDev.css"

const STEPS = [
  { key: "open", label: "読み込み" },
  { key: "seconds", label: "秒の調整", todo: true },
  { key: "stations", label: "駅の配線" },
  { key: "tracks", label: "番線の割り当て", todo: true },
  { key: "operations", label: "運用・運番", todo: true },
  { key: "export", label: "確認して書き出す", todo: true },
]

const DIR_LABELS = ["下り", "上り", "兼用"]
const DIR_SHORT = ["下", "上", "兼"]

function cloneTracks(tracks) {
  return (tracks || []).map(track => ({ ...track }))
}

function stationStatus(station, proposal) {
  if (station.status === "confirmed") return { key: "ok", label: "確認済み" }
  if (!proposal || !sameTracks(station.tracks, proposal.tracks)) return { key: "edit", label: "変更あり" }
  if (proposal.review) return { key: "warn", label: "要確認" }
  return { key: "prop", label: "提案のまま" }
}

function timeAgo(ms) {
  const minutes = Math.round((Date.now() - ms) / 60000)
  if (minutes < 1) return "たった今"
  if (minutes < 60) return `${minutes}分前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}時間前`
  return `${Math.round(hours / 24)}日前`
}

function TrackChip({ track }) {
  const cls = track.kind === TRACK_KIND.stabling ? "st" : ["d", "u", "b"][track.dir] || "b"
  return <i className={`tr-chip-track ${cls}`}>{track.name || "?"}</i>
}

// 一覧ではホームを並べ、留置線は3線以上なら「留置×n」にまとめる
function TrackList({ tracks }) {
  const platforms = tracks.filter(track => track.kind !== TRACK_KIND.stabling)
  const stablings = tracks.filter(track => track.kind === TRACK_KIND.stabling)
  return (
    <span className="tr-tracks">
      {platforms.map((track, i) => <TrackChip key={i} track={track} />)}
      {stablings.length > 2
        ? <i className="tr-chip-track st" title={stablings.map(track => track.name).join("・")}>留置×{stablings.length}</i>
        : stablings.map((track, i) => <TrackChip key={`s${i}`} track={track} />)}
    </span>
  )
}

// 推測の根拠: 選んだ駅で、列車が線をふさいでいる時間を1日の帯で見せる
function EvidenceChart({ proposal, diaIndex }) {
  const lanes = useMemo(() => {
    if (!proposal) return []
    const pick = list => (list || []).filter(item => (Number(item.dia) || 0) === diaIndex)
    return [
      { key: "down", label: "下り停車", items: pick(proposal.evidence.down), cls: "d" },
      { key: "passDown", label: "下り通過", items: pick(proposal.evidence.passDown), cls: "p" },
      { key: "up", label: "上り停車", items: pick(proposal.evidence.up), cls: "u" },
      { key: "passUp", label: "上り通過", items: pick(proposal.evidence.passUp), cls: "p" },
      { key: "turn", label: "折返し", items: pick(proposal.evidence.turn), cls: "t" },
      { key: "stable", label: "留置", items: pick(proposal.evidence.stable), cls: "s" },
    ].filter(lane => lane.items.length)
  }, [proposal, diaIndex])

  const all = lanes.flatMap(lane => lane.items)
  if (!all.length) return <p className="tr-sub">このダイヤでは、この駅に止まる列車がありません。</p>

  const from = Math.floor(Math.min(4 * 3600, ...all.map(item => item.start)) / 3600) * 3600
  const to = Math.ceil(Math.max(25 * 3600, ...all.map(item => Math.min(item.end, from + 30 * 3600))) / 3600) * 3600
  const width = 460
  const left = 54
  const laneHeight = 20
  const height = lanes.length * laneHeight + 22
  const x = sec => left + ((Math.min(Math.max(sec, from), to) - from) / (to - from)) * (width - left - 18)
  const ticks = []
  for (let t = from; t <= to; t += 3 * 3600) ticks.push(t)

  return (
    <svg className="tr-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="線をふさいでいる時間">
      {ticks.map(t => (
        <g key={t}>
          <line x1={x(t)} y1={0} x2={x(t)} y2={height - 16} className="tr-chart-grid" />
          <text x={x(t)} y={height - 3} className="tr-chart-tick" textAnchor="middle">{formatSec(t % (24 * 3600))}</text>
        </g>
      ))}
      {lanes.map((lane, laneIndex) => (
        <g key={lane.key} transform={`translate(0 ${laneIndex * laneHeight})`}>
          <text x={0} y={13} className="tr-chart-label">{lane.label}</text>
          {lane.items.map((item, index) => (
            <rect
              key={index}
              className={`tr-chart-bar ${lane.cls}`}
              x={x(item.start)}
              y={4}
              width={Math.max(1.5, x(item.end) - x(item.start))}
              height={12}
              rx={2}
            >
              <title>{`${item.label}  ${formatSec(item.start % (24 * 3600))}〜${formatSec(item.end % (24 * 3600))}`}</title>
            </rect>
          ))}
        </g>
      ))}
    </svg>
  )
}

export default function TractisDev() {
  const [step, setStep] = useState("open")
  const [file, setFile] = useState(null) // readOudBuffer の結果
  const [buffer, setBuffer] = useState(null)
  const [proposals, setProposals] = useState([])
  const [stations, setStations] = useState([])
  const [selected, setSelected] = useState(0)
  const [diaIndex, setDiaIndex] = useState(0)
  const [settingsInfo, setSettingsInfo] = useState(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [drafts, setDrafts] = useState([])
  const [savedAt, setSavedAt] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    const previous = document.title
    document.title = "TrACTIS（テスト版） | ACTIS"
    return () => { document.title = previous }
  }, [])

  const refreshDrafts = useCallback(() => {
    listDrafts().then(setDrafts).catch(() => setDrafts([]))
  }, [])
  useEffect(() => { refreshDrafts() }, [refreshDrafts])

  // 作業内容をこのブラウザに残す（少し待ってから保存）
  useEffect(() => {
    if (!file || !buffer || !stations.length) return undefined
    const timer = setTimeout(() => {
      saveDraft({
        id: draftId(file.fileName, file.hash),
        fileName: file.fileName,
        hash: file.hash,
        buffer,
        step,
        stations: stations.map(({ index, name, tracks, status }) => ({ index, name, tracks, status })),
      }).then(() => setSavedAt(Date.now())).catch(() => {})
    }, 600)
    return () => clearTimeout(timer)
  }, [file, buffer, stations, step])

  const startFromBuffer = useCallback(async (arrayBuffer, fileName, savedStations = null) => {
    const loaded = await readOudBuffer(arrayBuffer, fileName)
    const proposed = proposeStations(loaded.parsed)
    let next = proposed.map(proposal => ({ index: proposal.index, name: proposal.name, tracks: cloneTracks(proposal.tracks), status: "proposed" }))
    if (savedStations) {
      next = next.map(station => {
        const saved = savedStations.find(item => item.index === station.index && item.name === station.name)
        return saved ? { ...station, tracks: cloneTracks(saved.tracks), status: saved.status || "proposed" } : station
      })
    }
    setFile(loaded)
    setBuffer(arrayBuffer)
    setProposals(proposed)
    setStations(next)
    setSelected(0)
    setDiaIndex(loaded.summary.diagrams[0]?.index ?? 0)
    return { loaded, next }
  }, [])

  const handleFiles = useCallback(async fileList => {
    const files = Array.from(fileList || [])
    if (!files.length) return
    setError("")
    setBusy(true)
    try {
      const oudFile = files.find(item => /\.oud2?$/i.test(item.name)) || files.find(item => !/\.json$/i.test(item.name))
      const jsonFile = files.find(item => /\.json$/i.test(item.name))
      let currentStations = stations
      let currentFile = file
      if (oudFile) {
        const { loaded, next } = await startFromBuffer(await oudFile.arrayBuffer(), oudFile.name)
        currentStations = next
        currentFile = loaded
        setSettingsInfo(null)
      }
      if (jsonFile) {
        if (!currentFile) throw new Error("先に .oud を読み込んでください（設定ファイルだけでは始められません）")
        const settings = parseSettingsText(await jsonFile.text())
        const result = applySettings(settings, currentStations)
        setStations(result.stations)
        setSettingsInfo({
          fileName: jsonFile.name,
          applied: result.applied.length,
          missing: result.missing,
          hashMismatch: Boolean(settings.h && settings.h !== currentFile.hash),
          sourceName: settings.f || "",
        })
      }
    } catch (err) {
      setError(err?.message || "読み込めませんでした")
    } finally {
      setBusy(false)
    }
  }, [file, stations, startFromBuffer])

  const resumeDraft = useCallback(async id => {
    setError("")
    setBusy(true)
    try {
      const draft = await loadDraft(id)
      if (!draft?.buffer) throw new Error("作業内容が見つかりませんでした")
      await startFromBuffer(draft.buffer, draft.fileName, draft.stations)
      setSettingsInfo(null)
      setStep(draft.step === "stations" ? "stations" : "open")
    } catch (err) {
      setError(err?.message || "作業内容を開けませんでした")
    } finally {
      setBusy(false)
    }
  }, [startFromBuffer])

  const removeDraft = useCallback(async id => {
    await deleteDraft(id).catch(() => {})
    refreshDrafts()
  }, [refreshDrafts])

  const exportSettings = useCallback(() => {
    if (!file) return
    const settings = buildSettings({ fileName: file.fileName, hash: file.hash, stations })
    downloadSettings(settings, settingsFileName(file.fileName))
  }, [file, stations])

  const updateStation = useCallback((index, updater) => {
    setStations(list => list.map(station => (station.index === index ? updater(station) : station)))
  }, [])

  const updateTrack = (trackIndex, patch) => {
    updateStation(selected, station => ({
      ...station,
      status: "proposed",
      tracks: station.tracks.map((track, i) => (i === trackIndex ? { ...track, ...patch } : track)),
    }))
  }
  const removeTrack = trackIndex => {
    updateStation(selected, station => ({ ...station, status: "proposed", tracks: station.tracks.filter((_, i) => i !== trackIndex) }))
  }
  const moveTrack = (trackIndex, delta) => {
    updateStation(selected, station => {
      const tracks = [...station.tracks]
      const target = trackIndex + delta
      if (target < 0 || target >= tracks.length) return station
      ;[tracks[trackIndex], tracks[target]] = [tracks[target], tracks[trackIndex]]
      return { ...station, status: "proposed", tracks }
    })
  }
  const addTrack = kind => {
    updateStation(selected, station => {
      const platforms = station.tracks.filter(track => track.kind !== TRACK_KIND.stabling).length
      const stablings = station.tracks.filter(track => track.kind === TRACK_KIND.stabling).length
      const track = kind === TRACK_KIND.stabling
        ? { name: `留置${stablings + 1}`, dir: TRACK_DIR.both, kind, capacity: 1, note: "" }
        : { name: String(platforms + 1), dir: TRACK_DIR.both, kind, note: "" }
      return { ...station, status: "proposed", tracks: [...station.tracks, track] }
    })
  }
  const resetStation = () => {
    const proposal = proposals[selected]
    updateStation(selected, station => ({ ...station, status: "proposed", tracks: cloneTracks(proposal?.tracks) }))
  }
  const confirmStation = () => {
    updateStation(selected, station => ({ ...station, status: "confirmed" }))
    const nextIndex = stations.findIndex(station => station.index > selected && station.status !== "confirmed")
    if (nextIndex !== -1) setSelected(stations[nextIndex].index)
  }
  const confirmAllProposed = () => {
    setStations(list => list.map(station => {
      const proposal = proposals[station.index]
      const state = stationStatus(station, proposal)
      return state.key === "prop" ? { ...station, status: "confirmed" } : station
    }))
  }

  const counts = useMemo(() => {
    const result = { ok: 0, prop: 0, warn: 0, edit: 0 }
    stations.forEach(station => { result[stationStatus(station, proposals[station.index]).key]++ })
    return result
  }, [stations, proposals])

  const current = stations.find(station => station.index === selected)
  const currentProposal = proposals[selected]

  const onDrop = event => {
    event.preventDefault()
    setDragOver(false)
    handleFiles(event.dataTransfer.files)
  }

  return (
    <div className="tr">
      <header className="tr-top">
        <img className="tr-logo" src="/brand/tractis-logo.png" alt="TrACTIS" width="1200" height="254" />
        <Link to="/tools/tractis" className="tr-by"><img src="/brand/actis-mark.png" alt="" width="240" height="92" />ACTIS のツール</Link>
        <span className="tr-badge">テスト版・管理者のみ</span>
        {file && <span className="tr-file"><b>{file.fileName}</b></span>}
        <span className="tr-local"><i />{file ? (savedAt ? `手元で作業中 · 自動保存 ${timeAgo(savedAt)}` : "手元で作業中") : "手元で作業（サーバーには送られません）"}</span>
        <span className="tr-spacer" />
        <button type="button" className="tr-btn" onClick={exportSettings} disabled={!file}>設定ファイルを書き出す</button>
        <button type="button" className="tr-btn pri" disabled title="テスト版ではまだ使えません">ACTIS にアップロード</button>
      </header>

      <nav className="tr-steps" aria-label="手順">
        {STEPS.map((item, i) => {
          const active = step === item.key
          const done = (item.key === "open" && file && step !== "open") || (item.key === "stations" && counts.ok === stations.length && stations.length > 0)
          const enabled = !item.todo && (item.key === "open" || file)
          return (
            <button
              type="button"
              key={item.key}
              className={`tr-step ${active ? "cur" : ""} ${done ? "done" : ""} ${item.todo ? "todo" : ""}`}
              disabled={!enabled}
              onClick={() => enabled && setStep(item.key)}
              title={item.todo ? "テスト版ではまだ作っていません" : undefined}
            >
              <span>{done && !active ? "✓" : i + 1}</span>{item.label}{item.todo && <em>未実装</em>}
            </button>
          )
        })}
      </nav>

      {error && <div className="tr-error" role="alert">{error}</div>}

      {step === "open" && (
        <main className="tr-open">
          <section className="tr-card tr-drop-card">
            <h1>旧 OuDia のダイヤを、ACTIS へ。</h1>
            <p className="tr-sub">.oud を読み込んで、旧 OuDia にない「駅の配線・番線・運用」を補います。テスト版で動くのは「駅の配線」までです。</p>
            <div
              className={`tr-zone ${dragOver ? "over" : ""}`}
              onDragOver={event => { event.preventDefault(); setDragOver(true) }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={event => { if (event.key === "Enter" || event.key === " ") inputRef.current?.click() }}
            >
              <div>
                <div className="tr-zone-icon">⇪</div>
                <div className="tr-zone-big">{busy ? "読み込んでいます…" : ".oud ファイルをここにドロップ"}</div>
                <div className="tr-sub">または <u>ファイルを選ぶ</u> · 前に書き出した設定ファイル（.actis.json）も一緒に選べます</div>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept=".oud,.oud2,.json"
                multiple
                hidden
                onChange={event => { handleFiles(event.target.files); event.target.value = "" }}
              />
            </div>

            {file && (
              <div className="tr-files">
                <div className="tr-f">
                  <div className="tr-f-icon">{file.kind === "oudiasecond" ? ".oud2" : ".oud"}</div>
                  <div>
                    <b>{file.fileName}</b>
                    <span className="tr-sub">
                      {file.kind === "oudiasecond" ? "OuDiaSecond 形式" : "旧 OuDia 形式"}（{file.fileType}）· {file.encoding} · 駅 {file.summary.stationCount} · 列車 {file.summary.trainCount} 本 · ダイヤ {file.summary.diagramCount}（{file.summary.diagrams.map(d => d.name).join("・")}）
                    </span>
                  </div>
                  <span className="tr-pill ok">読み込み済み</span>
                </div>
                {settingsInfo && (
                  <div className="tr-f">
                    <div className="tr-f-icon j">.json</div>
                    <div>
                      <b>{settingsInfo.fileName}</b>
                      <span className="tr-sub">
                        設定ファイル · 駅 {settingsInfo.applied} 駅に当てはめ
                        {settingsInfo.missing.length > 0 && ` · 見つからなかった駅: ${settingsInfo.missing.join("、")}`}
                        {settingsInfo.hashMismatch && ` · 元の .oud（${settingsInfo.sourceName || "不明"}）と中身が変わっています`}
                      </span>
                    </div>
                    <span className={`tr-pill ${settingsInfo.missing.length || settingsInfo.hashMismatch ? "warn" : "ok"}`}>
                      {settingsInfo.missing.length || settingsInfo.hashMismatch ? "一部だけ反映" : "自動で組み合わせ"}
                    </span>
                  </div>
                )}
              </div>
            )}
            {file?.kind === "oudiasecond" && (
              <p className="tr-note">OuDiaSecond の形式です。番線・運用が入っているので、ふつうは TrACTIS を通さず ACTIS にそのままアップロードできます（テストとして続けることはできます）。</p>
            )}
            <div className="tr-actions">
              <button type="button" className="tr-btn pri" disabled={!file} onClick={() => setStep("stations")}>駅の配線へ進む →</button>
            </div>
          </section>

          <aside className="tr-side">
            <section className="tr-card">
              <h2>続きから</h2>
              <p className="tr-sub">このブラウザに残っている作業</p>
              {drafts.length === 0 && <p className="tr-sub tr-empty">まだありません</p>}
              {drafts.map(draft => (
                <div className="tr-draft" key={draft.id}>
                  <button type="button" onClick={() => resumeDraft(draft.id)}>
                    <b>{draft.fileName}</b>
                    <span className="tr-sub">駅の配線 {draft.confirmed}/{draft.stationCount} 確認済み · {timeAgo(draft.updatedAt)}</span>
                  </button>
                  <div className="tr-bar"><i style={{ width: `${draft.stationCount ? (draft.confirmed / draft.stationCount) * 100 : 0}%` }} /></div>
                  <button type="button" className="tr-x" aria-label={`${draft.fileName} の作業を消す`} onClick={() => removeDraft(draft.id)}>×</button>
                </div>
              ))}
            </section>
            <section className="tr-card">
              <h2>テスト版でできること</h2>
              <ul className="tr-list">
                <li>旧 OuDia の .oud（Shift_JIS）を読み込む</li>
                <li>列車の止まり方から、駅のホーム・留置線の数を提案</li>
                <li>駅の配線を直して、確認済みにする</li>
                <li>設定を .actis.json に書き出し、次回一緒に読み込む</li>
                <li>作業内容をこのブラウザに自動で残す</li>
              </ul>
            </section>
          </aside>
        </main>
      )}

      {step === "stations" && file && (
        <main className="tr-stations">
          <section className="tr-card tr-list-card">
            <div className="tr-list-head">
              <div>
                <h2>駅の配線</h2>
                <p className="tr-sub">ダイヤから推測した線の数です。確認して、違うところを直してください。</p>
              </div>
              <span className="tr-spacer" />
              <span className="tr-pill ok">確認済み {counts.ok}</span>
              {counts.prop > 0 && <span className="tr-pill prop">提案のまま {counts.prop}</span>}
              {counts.warn > 0 && <span className="tr-pill warn">要確認 {counts.warn}</span>}
              {counts.edit > 0 && <span className="tr-pill edit">変更あり {counts.edit}</span>}
              {counts.prop > 0 && <button type="button" className="tr-btn sm" onClick={confirmAllProposed}>提案のままの駅をまとめて確認済みに</button>}
            </div>
            <div className="tr-table-wrap">
              <table className="tr-table">
                <thead>
                  <tr><th>駅</th><th>OuDia の規模</th><th>線</th><th>推測の根拠</th><th>状態</th></tr>
                </thead>
                <tbody>
                  {stations.map(station => {
                    const proposal = proposals[station.index]
                    const state = stationStatus(station, proposal)
                    return (
                      <tr key={station.index} className={station.index === selected ? "sel" : ""} onClick={() => setSelected(station.index)}>
                        <td><b>{station.name}</b></td>
                        <td><span className="tr-pill gray">{proposal?.scaleLabel}</span></td>
                        <td><TrackList tracks={station.tracks} /></td>
                        <td className="tr-why">{proposal?.reasons.join(" / ")}</td>
                        <td><span className={`tr-pill ${state.key}`}>{state.label}</span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="tr-legend">
              <span><TrackChip track={{ name: "1", dir: 0, kind: 0 }} /> 下り</span>
              <span><TrackChip track={{ name: "2", dir: 1, kind: 0 }} /> 上り</span>
              <span><TrackChip track={{ name: "3", dir: 2, kind: 0 }} /> 上下兼用</span>
              <span><TrackChip track={{ name: "留", dir: 2, kind: 1 }} /> 留置線</span>
            </div>
          </section>

          {current && (
            <section className="tr-card tr-detail">
              <div className="tr-detail-head">
                <div>
                  <h2 className="tr-big">{current.name}</h2>
                  <p className="tr-sub">{currentProposal?.scaleLabel} · 時刻表示「{currentProposal?.formatLabel}」{currentProposal?.isTerminal ? " · 終端の駅" : ""}</p>
                </div>
                <span className="tr-spacer" />
                <span className={`tr-pill ${stationStatus(current, currentProposal).key}`}>{stationStatus(current, currentProposal).label}</span>
              </div>

              <div className="tr-rows">
                <div className="tr-row hd"><span>番線</span><span>種類</span><span>向き・容量</span><span>メモ</span><span /></div>
                {current.tracks.map((track, i) => (
                  <div className={`tr-row ${track.kind === TRACK_KIND.stabling ? "stab" : ""}`} key={i}>
                    <input className="tr-input" value={track.name} aria-label="番線の名前" onChange={event => updateTrack(i, { name: event.target.value })} />
                    <select
                      className="tr-input"
                      value={track.kind}
                      aria-label="種類"
                      onChange={event => {
                        const kind = Number(event.target.value)
                        updateTrack(i, kind === TRACK_KIND.stabling ? { kind, dir: TRACK_DIR.both, capacity: track.capacity || 1 } : { kind })
                      }}
                    >
                      <option value={TRACK_KIND.platform}>ホーム</option>
                      <option value={TRACK_KIND.stabling}>留置線</option>
                    </select>
                    {track.kind === TRACK_KIND.stabling ? (
                      <label className="tr-cap">
                        <input
                          className="tr-input"
                          type="number"
                          min="1"
                          max="20"
                          value={track.capacity || 1}
                          onChange={event => updateTrack(i, { capacity: Math.max(1, Number(event.target.value) || 1) })}
                        />
                        編成まで
                      </label>
                    ) : (
                      <div className="tr-seg" role="group" aria-label="向き">
                        {DIR_SHORT.map((label, dir) => (
                          <button type="button" key={dir} className={track.dir === dir ? "on" : ""} onClick={() => updateTrack(i, { dir })} title={DIR_LABELS[dir]}>{label}</button>
                        ))}
                      </div>
                    )}
                    <input className="tr-input tr-memo" value={track.note || ""} placeholder="メモ" aria-label="メモ" onChange={event => updateTrack(i, { note: event.target.value })} />
                    <span className="tr-row-ops">
                      <button type="button" onClick={() => moveTrack(i, -1)} disabled={i === 0} aria-label="上へ">↑</button>
                      <button type="button" onClick={() => moveTrack(i, 1)} disabled={i === current.tracks.length - 1} aria-label="下へ">↓</button>
                      <button type="button" onClick={() => removeTrack(i)} aria-label="この線を消す">×</button>
                    </span>
                  </div>
                ))}
                <div className="tr-add">
                  <button type="button" onClick={() => addTrack(TRACK_KIND.platform)}>＋ ホーム</button>
                  <button type="button" onClick={() => addTrack(TRACK_KIND.stabling)}>＋ 留置線</button>
                </div>
              </div>

              <div className="tr-box">
                <div className="tr-box-head">
                  <b>推測の根拠</b>
                  <span className="tr-spacer" />
                  {file.summary.diagrams.length > 1 && (
                    <div className="tr-tabs">
                      {file.summary.diagrams.map(diagram => (
                        <button type="button" key={diagram.index} className={diaIndex === diagram.index ? "on" : ""} onClick={() => setDiaIndex(diagram.index)}>{diagram.name}</button>
                      ))}
                    </div>
                  )}
                </div>
                <ul className="tr-reasons">
                  {currentProposal?.reasons.map(reason => <li key={reason}>{reason}</li>)}
                </ul>
                <EvidenceChart proposal={currentProposal} diaIndex={diaIndex} />
                <p className="tr-sub">帯にカーソルを合わせると列車番号と時刻が出ます。時刻のない通過は前後の駅から割り振った目安です。</p>
              </div>

              <p className="tr-note">島式で上下兼用の線や、番線・留置線の名前はダイヤからはわかりません。実際の配線に合わせて直してください。</p>

              <div className="tr-actions">
                <button type="button" className="tr-btn" onClick={resetStation}>提案に戻す</button>
                <button type="button" className="tr-btn pri" onClick={confirmStation}>この駅を確認済みにする</button>
              </div>
            </section>
          )}
        </main>
      )}
    </div>
  )
}
