// TrACTIS 本体（テスト版・管理者のみ）
// 手順は「1. 読み込み」〜「5. 確認して書き出す」（3 は秒の調整と番線の割り当てを1画面にまとめた「時刻・番線」）。
// 作業はブラウザの中だけで行い、「5. 確認して書き出す」で ACTIS にアップロードしたときだけサーバーへ送る。

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { readOudBuffer } from "../../tractis/readOudFile.js"
import { proposeStations, sameTracks, formatSec, TRACK_KIND, TRACK_DIR } from "../../tractis/trackProposal.js"
import { buildSettings, downloadSettings, parseSettingsText, applySettings, applyDiaSettings, settingsFileName } from "../../tractis/settingsFile.js"
import { draftId, saveDraft, loadDraft, listDrafts, deleteDraft } from "../../tractis/draftStore.js"
import { buildModel, applySeconds } from "../../tractis/trainModel.js"
import { planDia, reassignTracks } from "../../tractis/plan.js"
import { buildOccupancy, findConflicts, directionWarnings, rebuildShunts, syncShuntTracks, splitAfter, removeTrain, appendTo, renumber, padNo, newOpId } from "../../tractis/operations.js"
import TimetableStep from "./tractis/TimetableStep.jsx"
import OperationsStep from "./tractis/OperationsStep.jsx"
import ExportStep from "./tractis/ExportStep.jsx"
import { STATION_TEMPLATES, templateTracks } from "../../tractis/stationTemplates.js"
import "./TractisDev.css"

const STEPS = [
  { key: "open", label: "読み込み" },
  { key: "stations", label: "駅の配線" },
  { key: "tracks", label: "時刻・番線" },
  { key: "operations", label: "運用・運番" },
  { key: "export", label: "確認して書き出す" },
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

const HISTORY_LIMIT = 60

// 入力欄の中では、ブラウザの「元に戻す」をそのまま使う
function isTextTarget(target) {
  const tag = target?.tagName
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable
}

const EMPTY_WORK = { seconds: {}, assign: {}, manual: {}, ops: {}, planned: {}, stationSig: null }

// 駅の配線の「形」（番線の割り当てに効くところだけ）。割り当て後に変わったかを見る
function stationsSignature(stations) {
  return JSON.stringify(stations.map(station => station.tracks.map(track => [track.dir, track.kind, track.kind === TRACK_KIND.stabling ? (track.capacity || 1) : 0])))
}

// 手で決めた番線のうち、いまの配線でもホームとして残っているものだけ
function validManual(manual, assign, stations) {
  const next = {}
  Object.keys(manual || {}).forEach(cell => {
    const [key, station] = [cell.slice(0, cell.lastIndexOf("|")), Number(cell.slice(cell.lastIndexOf("|") + 1))]
    const track = stations[station]?.tracks?.[assign?.[key]?.[station]]
    if (track && track.kind !== TRACK_KIND.stabling) next[cell] = true
  })
  return next
}

function trainsOnly(ops) {
  return (ops || []).map(op => ({ ...op, items: op.items.filter(item => item.t === "r") }))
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
  const [work, setWork] = useState(EMPTY_WORK)
  const inputRef = useRef(null)

  // 同じファイルの作業を別のタブでも開いていないか（両方で直すと、あとで保存した方だけが残るため）
  const [otherTab, setOtherTab] = useState(false)
  const tabId = useRef(Math.random().toString(36).slice(2))
  const currentDraftId = file ? draftId(file.fileName, file.hash) : null
  useEffect(() => {
    if (!currentDraftId || typeof BroadcastChannel === "undefined") return undefined
    const channel = new BroadcastChannel("tractis-drafts")
    const me = tabId.current
    channel.onmessage = event => {
      const message = event.data
      if (message?.id !== currentDraftId || message.tab === me) return
      if (message.type === "hello") {
        setOtherTab(true)
        channel.postMessage({ type: "here", id: currentDraftId, tab: me })
      } else if (message.type === "here") {
        setOtherTab(true)
      } else if (message.type === "bye") {
        setOtherTab(false)
      }
    }
    channel.postMessage({ type: "hello", id: currentDraftId, tab: me })
    // タブを閉じたときは React の後始末が走らないので、ここで知らせる
    const bye = () => channel.postMessage({ type: "bye", id: currentDraftId, tab: me })
    window.addEventListener("pagehide", bye)
    return () => {
      window.removeEventListener("pagehide", bye)
      bye()
      channel.close()
      setOtherTab(false)
    }
  }, [currentDraftId])

  // ---- 元に戻す・やり直す（駅の配線と作業内容のスナップショット） ----
  const history = useRef({ undo: [], redo: [], lastTag: null, lastAt: 0 })
  const [historySize, setHistorySize] = useState({ undo: 0, redo: 0 })
  const snapshot = useRef({ stations: [], work: EMPTY_WORK })
  useEffect(() => { snapshot.current = { stations, work } }, [stations, work])
  const syncHistorySize = useCallback(() => {
    setHistorySize({ undo: history.current.undo.length, redo: history.current.redo.length })
  }, [])
  // 手で変える直前に呼ぶ。tag が同じで続けて（1秒以内）変えたもの（文字の入力など）は1回にまとめる
  const record = useCallback((tag = null) => {
    const h = history.current
    const now = Date.now()
    if (tag && h.lastTag === tag && now - h.lastAt < 1000) {
      h.lastAt = now
      return
    }
    h.undo.push(snapshot.current)
    if (h.undo.length > HISTORY_LIMIT) h.undo.shift()
    h.redo = []
    h.lastTag = tag
    h.lastAt = now
    syncHistorySize()
  }, [syncHistorySize])
  const resetHistory = useCallback(() => {
    history.current = { undo: [], redo: [], lastTag: null, lastAt: 0 }
    syncHistorySize()
  }, [syncHistorySize])
  const undo = useCallback(() => {
    const h = history.current
    const previous = h.undo.pop()
    if (!previous) return
    h.redo.push(snapshot.current)
    h.lastTag = null
    setStations(previous.stations)
    setWork(previous.work)
    syncHistorySize()
  }, [syncHistorySize])
  const redo = useCallback(() => {
    const h = history.current
    const next = h.redo.pop()
    if (!next) return
    h.undo.push(snapshot.current)
    h.lastTag = null
    setStations(next.stations)
    setWork(next.work)
    syncHistorySize()
  }, [syncHistorySize])
  useEffect(() => {
    const onKey = event => {
      if (!(event.ctrlKey || event.metaKey) || isTextTarget(event.target)) return
      const key = event.key.toLowerCase()
      if (key === "z" && !event.shiftKey) { event.preventDefault(); undo() }
      else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo() }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [undo, redo])

  // 列車のモデル（秒の調整前・後）
  const baseModel = useMemo(() => (file ? buildModel(file.parsed) : null), [file])
  const effModel = useMemo(() => (baseModel ? applySeconds(baseModel, work.seconds) : null), [baseModel, work.seconds])
  const types = baseModel?.types || []
  const stationSig = useMemo(() => stationsSignature(stations), [stations])
  const stationsChanged = Boolean(work.stationSig && work.stationSig !== stationSig)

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
        work,
      }).then(() => setSavedAt(Date.now())).catch(() => {})
    }, 600)
    return () => clearTimeout(timer)
  }, [file, buffer, stations, step, work])

  // タブを閉じる・再読み込みするときは、待たずに保存する
  const latestDraft = useRef(null)
  useEffect(() => {
    latestDraft.current = file && buffer && stations.length ? {
      id: draftId(file.fileName, file.hash),
      fileName: file.fileName,
      hash: file.hash,
      buffer,
      step,
      stations: stations.map(({ index, name, tracks, status }) => ({ index, name, tracks, status })),
      work,
    } : null
  }, [file, buffer, stations, step, work])
  useEffect(() => {
    const flush = () => { if (latestDraft.current) saveDraft(latestDraft.current).catch(() => {}) }
    const onVisibility = () => { if (document.visibilityState === "hidden") flush() }
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [])

  const startFromBuffer = useCallback(async (arrayBuffer, fileName, savedStations = null, savedWork = null) => {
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
    setWork(savedWork ? { ...EMPTY_WORK, ...savedWork } : EMPTY_WORK)
    resetHistory()
    return { loaded, next }
  }, [resetHistory])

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
        if (!oudFile) record()
        const result = applySettings(settings, currentStations)
        setStations(result.stations)
        const { work: diaWork, report } = applyDiaSettings(settings, buildModel(currentFile.parsed), currentFile.summary.diagrams)
        if (report.dias.length) {
          setWork(previous => {
            const next = { ...previous, seconds: { ...previous.seconds }, assign: { ...previous.assign }, manual: { ...previous.manual }, ops: { ...previous.ops }, planned: { ...previous.planned } }
            for (const key of ["seconds", "assign", "manual", "ops", "planned"]) Object.assign(next[key], diaWork[key])
            next.stationSig = stationsSignature(result.stations)
            return next
          })
        }
        setSettingsInfo({
          report,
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
  }, [file, stations, startFromBuffer, record])

  const resumeDraft = useCallback(async id => {
    setError("")
    setBusy(true)
    try {
      const draft = await loadDraft(id)
      if (!draft?.buffer) throw new Error("作業内容が見つかりませんでした")
      await startFromBuffer(draft.buffer, draft.fileName, draft.stations, draft.work || null)
      setSettingsInfo(null)
      // 以前の「秒の調整」は「時刻・番線」にまとめた
      const savedStep = draft.step === "seconds" ? "tracks" : draft.step
      setStep(STEPS.some(item => item.key === savedStep) ? savedStep : "open")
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
    const settings = buildSettings({ fileName: file.fileName, hash: file.hash, stations, model: baseModel, work, diagrams: file.summary.diagrams })
    downloadSettings(settings, settingsFileName(file.fileName))
  }, [file, stations, baseModel, work])

  // ---- 秒の調整 ----
  const setSecond = useCallback((dia, key, station, side, value) => {
    record(`sec|${dia}|${key}|${station}|${side}`)
    setWork(previous => {
      const diaSeconds = { ...(previous.seconds[dia] || {}) }
      const byStation = { ...(diaSeconds[key] || {}) }
      const pair = [...(byStation[station] || [0, 0])]
      pair[side] = Math.round(Number(value) || 0)
      if (!pair[0] && !pair[1]) delete byStation[station]
      else byStation[station] = pair
      if (Object.keys(byStation).length) diaSeconds[key] = byStation
      else delete diaSeconds[key]
      return { ...previous, seconds: { ...previous.seconds, [dia]: diaSeconds } }
    })
  }, [record])
  const setSecondsForDia = useCallback((dia, value) => {
    record()
    setWork(previous => {
      const cleaned = {}
      Object.entries(value || {}).forEach(([key, byStation]) => {
        const kept = {}
        Object.entries(byStation || {}).forEach(([station, pair]) => { if (pair?.[0] || pair?.[1]) kept[station] = pair })
        if (Object.keys(kept).length) cleaned[key] = kept
      })
      return { ...previous, seconds: { ...previous.seconds, [dia]: cleaned } }
    })
  }, [record])

  // ---- 運用・番線の自動計画（番線の割り当て・運用の手順を開いたときに、まだのダイヤだけ） ----
  useEffect(() => {
    if (!effModel || (step !== "tracks" && step !== "operations" && step !== "export")) return
    const pending = file.summary.diagrams.filter(diagram => !work.planned[diagram.index])
    if (!pending.length) return
    setWork(previous => {
      const next = { ...previous, assign: { ...previous.assign }, ops: { ...previous.ops }, planned: { ...previous.planned }, manual: { ...previous.manual } }
      for (const diagram of pending) {
        const dia = diagram.index
        const result = planDia({ model: effModel, dia, stations, ops: previous.ops[dia] ? trainsOnly(previous.ops[dia]) : null, current: previous.assign[dia] || {}, manual: previous.manual[dia] || {} })
        next.assign[dia] = result.assign
        next.ops[dia] = result.ops
        next.planned[dia] = true
      }
      next.stationSig = stationSig
      return next
    })
  }, [effModel, step, file, work.planned, stations, stationSig])

  // 番線を決める（track が null なら自動に戻す）。moves = [[trainKey, station, track|null], ...]
  const setTracks = useCallback((dia, moves) => {
    record()
    setWork(previous => {
      const assign = { ...(previous.assign[dia] || {}) }
      const manual = { ...(previous.manual[dia] || {}) }
      let needAuto = false
      for (const [key, station, track] of moves) {
        assign[key] = { ...(assign[key] || {}) }
        if (track === null) {
          delete manual[`${key}|${station}`]
          needAuto = true
        } else {
          assign[key][station] = track
          manual[`${key}|${station}`] = true
        }
      }
      let nextAssign = assign
      if (needAuto) nextAssign = reassignTracks({ model: effModel, dia, stations, ops: previous.ops[dia] || [], current: assign, manual })
      const ops = syncShuntTracks({ model: effModel, dia, ops: previous.ops[dia] || [], assign: nextAssign })
      return { ...previous, assign: { ...previous.assign, [dia]: nextAssign }, manual: { ...previous.manual, [dia]: manual }, ops: { ...previous.ops, [dia]: ops } }
    })
  }, [effModel, stations, record])

  const reassign = useCallback((dia, { resetManual = false } = {}) => {
    record()
    setWork(previous => {
      const manual = resetManual ? {} : validManual(previous.manual[dia], previous.assign[dia], stations)
      const assign = reassignTracks({ model: effModel, dia, stations, ops: previous.ops[dia] || [], current: previous.assign[dia] || {}, manual })
      const ops = syncShuntTracks({ model: effModel, dia, ops: previous.ops[dia] || [], assign })
      return { ...previous, assign: { ...previous.assign, [dia]: assign }, manual: { ...previous.manual, [dia]: manual }, ops: { ...previous.ops, [dia]: ops } }
    })
  }, [effModel, stations, record])

  // 運用はそのままで、番線と入換を作り直す（駅の配線を変えたあと）。reinfer なら運用も推測からやり直す
  const replan = useCallback((onlyDia = null, { reinfer = false } = {}) => {
    record()
    setWork(previous => {
      const next = { ...previous, assign: { ...previous.assign }, ops: { ...previous.ops }, manual: { ...previous.manual }, planned: { ...previous.planned } }
      for (const diagram of file.summary.diagrams) {
        const dia = diagram.index
        if (onlyDia !== null && dia !== onlyDia) continue
        const manual = reinfer ? {} : validManual(previous.manual[dia], previous.assign[dia], stations)
        const result = planDia({ model: effModel, dia, stations, ops: reinfer ? null : trainsOnly(previous.ops[dia]), current: previous.assign[dia] || {}, manual })
        next.assign[dia] = result.assign
        next.ops[dia] = result.ops
        next.manual[dia] = manual
        next.planned[dia] = true
      }
      if (onlyDia === null) next.stationSig = stationSig
      return next
    })
  }, [effModel, file, stations, stationSig, record])

  // 運用の編集。mutate で直接書き換えるか、action で分ける・外す・つなぐ・作る・入換の作り直し
  const editOps = useCallback((dia, mutate, action = null) => {
    record(action ? null : `ops|${dia}`)
    setWork(previous => {
      let ops = previous.ops[dia] || []
      let rebuildIds = []
      if (mutate) ops = mutate(ops)
      if (action?.split) ({ ops, ids: rebuildIds } = splitAfter(ops, ...action.split))
      if (action?.remove) ({ ops, ids: rebuildIds } = removeTrain(ops, ...action.remove))
      if (action?.append) ({ ops, ids: rebuildIds } = appendTo(ops, ...action.append))
      if (action?.create) {
        const created = { id: newOpId(), no: padNo(ops.length, ops.length + 1), items: [{ t: "r", key: action.create }] }
        ops = [...ops, created]
        rebuildIds = [created.id]
      }
      if (action?.rebuild) rebuildIds = [action.rebuild]
      const assign = previous.assign[dia] || {}
      if (rebuildIds.length) {
        ops = rebuildShunts({ model: effModel, dia, ops: ops.map(op => (rebuildIds.includes(op.id) ? { ...op, items: op.items } : op)), stations, assign, targetIds: rebuildIds })
      }
      ops = syncShuntTracks({ model: effModel, dia, ops, assign })
      return { ...previous, ops: { ...previous.ops, [dia]: ops } }
    })
  }, [effModel, stations, record])

  const renumberOps = useCallback(dia => {
    record()
    setWork(previous => ({ ...previous, ops: { ...previous.ops, [dia]: renumber(effModel, dia, previous.ops[dia] || []) } }))
  }, [effModel, record])

  // 重なり・容量・つながりの確認（ダイヤごと）
  const analysis = useMemo(() => {
    if (!effModel || (step !== "tracks" && step !== "operations" && step !== "export")) return {}
    const result = {}
    for (const diagram of file.summary.diagrams) {
      const dia = diagram.index
      if (!work.planned[dia]) continue
      const ctx = { model: effModel, dia, ops: work.ops[dia] || [], stations, assign: work.assign[dia] || {} }
      const { occ, issues } = buildOccupancy(ctx)
      result[dia] = { occ, issues, conflicts: findConflicts(occ, stations), dirWarnings: directionWarnings(ctx) }
    }
    return result
  }, [effModel, step, file, work.planned, work.ops, work.assign, stations])

  const updateStation = useCallback((index, updater) => {
    setStations(list => list.map(station => (station.index === index ? updater(station) : station)))
  }, [])

  const updateTrack = (trackIndex, patch) => {
    record(`track|${selected}|${trackIndex}|${Object.keys(patch).join(",")}`)
    updateStation(selected, station => ({
      ...station,
      status: "proposed",
      tracks: station.tracks.map((track, i) => (i === trackIndex ? { ...track, ...patch } : track)),
    }))
  }
  const removeTrack = trackIndex => {
    record()
    updateStation(selected, station => ({ ...station, status: "proposed", tracks: station.tracks.filter((_, i) => i !== trackIndex) }))
  }
  const moveTrack = (trackIndex, delta) => {
    record()
    updateStation(selected, station => {
      const tracks = [...station.tracks]
      const target = trackIndex + delta
      if (target < 0 || target >= tracks.length) return station
      ;[tracks[trackIndex], tracks[target]] = [tracks[target], tracks[trackIndex]]
      return { ...station, status: "proposed", tracks }
    })
  }
  const addTrack = kind => {
    record()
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
    record()
    const proposal = proposals[selected]
    updateStation(selected, station => ({ ...station, status: "proposed", tracks: cloneTracks(proposal?.tracks) }))
  }
  const confirmStation = () => {
    record()
    updateStation(selected, station => ({ ...station, status: "confirmed" }))
    const nextIndex = stations.findIndex(station => station.index > selected && station.status !== "confirmed")
    if (nextIndex !== -1) setSelected(stations[nextIndex].index)
  }
  const applyTemplate = id => {
    const tracks = templateTracks(id)
    if (!tracks) return
    record()
    updateStation(selected, station => ({ ...station, status: "proposed", tracks }))
  }
  const confirmAllProposed = () => {
    record()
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

  const stepClean = useMemo(() => {
    const dias = file?.summary.diagrams || []
    const ready = dias.length > 0 && dias.every(diagram => analysis[diagram.index])
    return {
      tracks: ready && dias.every(diagram => !analysis[diagram.index].conflicts.some(item => stations[item.station]?.tracks?.[item.track]?.kind !== TRACK_KIND.stabling) && !analysis[diagram.index].dirWarnings.length),
      operations: ready && dias.every(diagram => !analysis[diagram.index].issues.length && !analysis[diagram.index].conflicts.some(item => stations[item.station]?.tracks?.[item.track]?.kind === TRACK_KIND.stabling)),
    }
  }, [analysis, file, stations])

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
        <span className="tr-history" role="group" aria-label="元に戻す・やり直す">
          <button type="button" className="tr-btn sm" onClick={undo} disabled={!historySize.undo} title="元に戻す（Ctrl+Z）">↶ 元に戻す</button>
          <button type="button" className="tr-btn sm" onClick={redo} disabled={!historySize.redo} title="やり直す（Ctrl+Shift+Z / Ctrl+Y）">↷ やり直す</button>
        </span>
        <button type="button" className="tr-btn" onClick={exportSettings} disabled={!file}>設定ファイルを書き出す</button>
        <button type="button" className="tr-btn pri" disabled={!file} onClick={() => setStep("export")}>ACTIS にアップロード</button>
      </header>

      <nav className="tr-steps" aria-label="手順">
        {STEPS.map((item, i) => {
          const active = step === item.key
          const done = (item.key === "open" && file && step !== "open")
            || (item.key === "stations" && counts.ok === stations.length && stations.length > 0)
            || (item.key === "tracks" && stepClean.tracks)
            || (item.key === "operations" && stepClean.operations)
          const enabled = item.key === "open" || Boolean(file)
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
      {otherTab && (
        <div className="tr-error" role="alert">
          このファイルの作業を、別のタブでも開いています。両方で直すと、あとで保存した方の内容だけが残ります。どちらか一方のタブを閉じてください。
        </div>
      )}

      {step === "open" && (
        <main className="tr-open">
          <section className="tr-card tr-drop-card">
            <h1>旧 OuDia のダイヤを、ACTIS へ。</h1>
            <p className="tr-sub">.oud を読み込んで、旧 OuDia にない「秒・駅の配線・番線・運用」を補い、ACTIS にアップロードします。</p>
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
                        {settingsInfo.report?.dias.length > 0 && ` · 秒・番線・運用を ${settingsInfo.report.dias.join("・")} に当てはめ`}
                        {settingsInfo.report?.missingDias.length > 0 && ` · 見つからなかったダイヤ: ${settingsInfo.report.missingDias.join("、")}`}
                        {settingsInfo.report?.missingTrains.length > 0 && ` · 見つからなかった列車 ${settingsInfo.report.missingTrains.length} 本（${settingsInfo.report.missingTrains.slice(0, 5).join("、")}${settingsInfo.report.missingTrains.length > 5 ? " ほか" : ""}）`}
                        {settingsInfo.report?.changedTimes.length > 0 && ` · 元の時刻が変わっていて秒を当てなかったところ ${settingsInfo.report.changedTimes.length} か所（${settingsInfo.report.changedTimes.slice(0, 3).join("、")}${settingsInfo.report.changedTimes.length > 3 ? " ほか" : ""}）`}
                        {settingsInfo.report?.missingOpTrains.length > 0 && ` · 運用から外した列車 ${settingsInfo.report.missingOpTrains.length} 本`}
                      </span>
                    </div>
                    {(() => {
                      const report = settingsInfo.report
                      const partial = settingsInfo.missing.length || settingsInfo.hashMismatch || report?.missingDias.length || report?.missingTrains.length || report?.changedTimes.length || report?.missingOpTrains.length
                      return <span className={`tr-pill ${partial ? "warn" : "ok"}`}>{partial ? "一部だけ反映" : "自動で組み合わせ"}</span>
                    })()}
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
                    <span className="tr-sub">駅の配線 {draft.confirmed}/{draft.stationCount} 確認済み{draft.opsCount ? ` · 運用 ${draft.opsCount}` : ""} · {timeAgo(draft.updatedAt)}</span>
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
                <li>着発に秒を足す（1か所ずつ・まとめて）</li>
                <li>列車の止まり方から、駅のホーム・留置線の数を提案</li>
                <li>番線を自動で割り当て、重なりを直す</li>
                <li>運用を推測し、分ける・つなぐ・入換（出区・入区）を直す</li>
                <li>設定を .actis.json に書き出し、次回一緒に読み込む</li>
                <li>補った内容で ACTIS にアップロード（新規・上書き）</li>
                <li>操作を元に戻す・やり直す（Ctrl+Z / Ctrl+Shift+Z）</li>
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

              <label className="tr-template">
                <span>テンプレートから</span>
                <select
                  className="tr-input"
                  value=""
                  onChange={event => { if (event.target.value) applyTemplate(event.target.value) }}
                  aria-label="駅の配線のテンプレート"
                >
                  <option value="">よくある形を選ぶ…（今の線は置き換わります）</option>
                  {STATION_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.label} — {template.hint}</option>)}
                </select>
              </label>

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
              <div className="tr-actions">
                <button type="button" className="tr-btn" onClick={() => setStep("tracks")}>時刻・番線へ →</button>
              </div>
            </section>
          )}
        </main>
      )}


      {(step === "tracks" || step === "operations" || step === "export") && file && effModel && file.summary.diagrams.some(diagram => !analysis[diagram.index]) && (
        <main className="tr-work"><section className="tr-card tr-work-main"><p className="tr-sub">番線と運用を組み立てています…</p></section></main>
      )}

      {step === "tracks" && file && effModel && file.summary.diagrams.every(diagram => analysis[diagram.index]) && (
        <TimetableStep
          file={file}
          effModel={effModel}
          stations={stations}
          model={baseModel}
          types={types}
          setSecond={setSecond}
          setSecondsForDia={setSecondsForDia}
          work={work}
          analysis={analysis}
          setTracks={setTracks}
          clearManual={dia => reassign(dia, { resetManual: true })}
          reassign={dia => reassign(dia)}
          replan={() => replan()}
          stationsChanged={stationsChanged}
          onNext={() => setStep("operations")}
        />
      )}

      {step === "operations" && file && effModel && file.summary.diagrams.every(diagram => analysis[diagram.index]) && (
        <OperationsStep
          file={file}
          effModel={effModel}
          stations={stations}
          work={work}
          analysis={analysis}
          editOps={editOps}
          onRenumber={renumberOps}
          onRebuild={(dia, options) => replan(dia, options)}
        />
      )}

      {step === "export" && file && baseModel && file.summary.diagrams.every(diagram => analysis[diagram.index]) && (
        <ExportStep
          file={file}
          model={baseModel}
          stations={stations}
          work={work}
          analysis={analysis}
          onExportSettings={exportSettings}
          onGoto={setStep}
        />
      )}
    </div>
  )
}
