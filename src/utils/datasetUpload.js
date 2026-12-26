// OUD2 の解析結果を ACTIS のデータセットとして保存する処理（OUD2アップロードと TrACTIS で共通）
import { ref, update } from "firebase/database"
import { database } from "../firebase/config"
import { pickDiagram } from "../parser/oud2Parser"
import { dropUnused, packTrain } from "../data/trainCodec"
import { canSavePacked } from "../data/storageFormat"
import { trainIdOf } from "./trainId"
import { clearDatasetCache, readDatasetNode, slimFiles } from "../data/datasetStore"

// アップロードの単位（ファイル × ダイヤ）を作る
export function buildUnits(parsedFiles, selections) {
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

export function defaultSelection(parsed) {
  const diagrams = Array.isArray(parsed?.diagrams) ? parsed.diagrams : []
  const withTrains = diagrams.filter(diagram => (diagram.kudariCount || 0) + (diagram.noboriCount || 0) > 0)
  return (withTrains.length ? withTrains : diagrams).map(diagram => diagram.index)
}

// データセットの元のファイル名（名前変更しても変わらない）。複数ファイルなら並べ替えてまとめる
export function fileKeyOf(files) {
  return (Array.isArray(files) ? files : [])
    .map(file => String(file?.fileName || "").trim())
    .filter(Boolean)
    .sort()
    .join("\n")
}

// 同じファイル名で取り込み済みのダイヤ（上書き先の候補）
// ダイヤを分けて取り込んだもの（groupId）はグループ単位で1つの候補にする
export function findOverwriteCandidates(existing, parsedFiles, units) {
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
export function planOverwrite(candidate, units, now) {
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
export function missingRosterTrains(plan) {
  const missing = []
  for (const entry of plan) {
    if (!entry.existing) continue
    const ids = new Set()
    for (const unit of entry.units) {
      for (const direction of ["Kudari", "Nobori"]) {
        for (const train of unit.data?.trains?.[direction] || []) {
          if (train?.trainNo) ids.add(trainIdOf(entry.datasetId, direction, train.trainNo))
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
export function buildShareRefresh(uid, shareId, entry, writes, now) {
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
// packed: 列車を短い形（trainCodec.js）にする
export function buildDatasetWrites(uid, datasetId, datasets, meta, now, overwrite = false, packed = canSavePacked()) {
  const updates = {}
  let trainCount = 0

  for (const dataset of datasets) {
    const railwayName = dataset?.railwayName || dataset?.fileName || "路線"
    const lineKey = `${datasetId}_` + String(railwayName).replace(/[.#$/[\]]/g, "_")
    for (const direction of ["Kudari", "Nobori"]) {
      for (const train of dataset?.trains?.[direction] || []) {
        if (!train?.trainNo) continue
        const trainId = trainIdOf(datasetId, direction, train.trainNo)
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
        updates[`users/${uid}/trains/${trainId}`] = packed ? packTrain(trainForFirebase, lineKey, dataset?.stations) : dropUnused(trainForFirebase)
        trainCount++
      }
    }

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



// 解析結果のダイヤ（unit）の追加項目。TrACTIS から来たものは supplement（補った内容）を持つ
function unitMeta(unit) {
  return {
    source: unit?.extra?.source || "oud2",
    supplement: unit?.extra?.supplement ?? null,
  }
}

/**
 * ダイヤ（units）を保存する。candidate を渡すとその既存のダイヤに上書きする。
 * 戻り値: { datasetId, trainCount, shareFailed }
 */
export async function saveUnits({ uid, units, candidate = null }) {
  if (!uid) throw new Error("ACTISアカウントにログインしてください。")
  if (!units?.length) throw new Error("取り込むダイヤを1つ以上選んでください。")

  const now = Date.now()
  const updates = {}
  let trainCount = 0
  let datasetId = ""

  if (candidate) {
    const plan = planOverwrite(candidate, units, now)
    const overwriteIds = new Set(plan.filter(entry => entry.existing).map(entry => entry.datasetId))

    // 上書きするデータセットの古い列車・路線を消す（新しい内容を後から書くので、同じIDはそのまま置き換わる）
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
      const result = buildDatasetWrites(uid, entry.datasetId, entry.units.map(unit => unit.data), { ...unitMeta(entry.units[0]), ...entry.meta }, now, Boolean(entry.existing))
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
      } catch (shareError) {
        console.error("Shared dataset refresh error:", shareError)
        shareFailed = true
      }
    }
    return { datasetId, trainCount, shareFailed }
  }

  if (!units.some(unit => unit.multi)) {
    // ダイヤを分けない場合（どのファイルもダイヤが1つ）は、これまでどおり1つのデータセットにまとめる
    datasetId = `dataset_${now}`
    const result = buildDatasetWrites(uid, datasetId, units.map(unit => unit.data), unitMeta(units[0]), now)
    Object.assign(updates, result.updates)
    trainCount += result.trainCount
  } else {
    // ダイヤごとに別のデータセットにし、同じ groupId で束ねる（画面上部のタブで切り替え）
    const groupId = `group_${now}`
    units.forEach((unit, order) => {
      const id = `dataset_${now}_${order + 1}`
      const result = buildDatasetWrites(uid, id, [unit.data], { ...unitMeta(unit), diaName: unit.diaName, diaIndex: unit.diaIndex, groupId, groupOrder: order }, now)
      Object.assign(updates, result.updates)
      trainCount += result.trainCount
      if (!datasetId) datasetId = id
    })
  }

  await update(ref(database), updates)
  return { datasetId, trainCount, shareFailed: false }
}

// ---- 上書きの差分（追加・削除・時刻などが変わった列車） ----

const DIRECTION_LABEL = { Kudari: "下り", Nobori: "上り" }

function rowTime(row) {
  return String(row?.departure || row?.arrival || "").trim()
}

function stationRows(train) {
  return (Array.isArray(train?.stations) ? train.stations : []).filter(Boolean)
}

function clockText(raw) {
  const digits = String(raw || "").replace(/[^0-9]/g, "")
  if (!digits) return "—"
  const hm = digits.length > 4 ? digits.slice(0, -2) : digits
  const hour = hm.slice(0, -2) || "0"
  const minute = hm.slice(-2)
  const second = digits.length > 4 ? `:${digits.slice(-2)}` : ""
  return `${Number(hour)}:${minute}${second}`
}

// 2つの列車の違いを、人が読める短い文の配列で返す（違いがなければ空）
export function describeTrainChanges(before, after) {
  const changes = []
  if ((before?.type || "") !== (after?.type || "")) changes.push(`種別 ${before?.type || "なし"} → ${after?.type || "なし"}`)
  const oldRows = new Map(stationRows(before).map(row => [row.name, row]))
  const newRows = new Map(stationRows(after).map(row => [row.name, row]))
  const firstOld = stationRows(before)[0]?.name
  const firstNew = stationRows(after)[0]?.name
  const lastOld = stationRows(before).at(-1)?.name
  const lastNew = stationRows(after).at(-1)?.name
  if (firstOld !== firstNew || lastOld !== lastNew) changes.push(`区間 ${firstOld || "?"}〜${lastOld || "?"} → ${firstNew || "?"}〜${lastNew || "?"}`)
  for (const [name, row] of newRows) {
    const old = oldRows.get(name)
    if (!old) continue
    if (String(old.arrival || "") !== String(row.arrival || "") || String(old.departure || "") !== String(row.departure || "")) {
      changes.push(`${name} ${clockText(rowTime(old))} → ${clockText(rowTime(row))}`)
    } else if (String(old.track || "") !== String(row.track || "")) {
      changes.push(`${name} 番線 ${old.track || "なし"} → ${row.track || "なし"}`)
    }
    if (Boolean(old.isPass) !== Boolean(row.isPass)) changes.push(`${name} ${row.isPass ? "停車 → 通過" : "通過 → 停車"}`)
  }
  if ((before?.unyo || "") !== (after?.unyo || "") && (before?.unyo || after?.unyo)) changes.push(`運用 ${before?.unyo || "なし"} → ${after?.unyo || "なし"}`)
  return changes
}

/**
 * 上書きしたときの差分。plan は planOverwrite の結果。
 * 戻り値: [{ datasetId, label, isNew, added: [], removed: [], changed: [{ label, changes }] }]
 */
export async function overwriteDiff(uid, plan) {
  const result = []
  for (const entry of plan) {
    const label = entry.meta?.diaName || entry.existing?.diaName || entry.existing?.name || "ダイヤ"
    const built = buildDatasetWrites(uid, entry.datasetId, entry.units.map(unit => unit.data), {}, 0, Boolean(entry.existing), false)
    const prefix = `users/${uid}/trains/`
    const next = new Map()
    Object.entries(built.updates).forEach(([path, value]) => {
      if (path.startsWith(prefix)) next.set(path.slice(prefix.length), value)
    })
    if (!entry.existing) {
      result.push({ datasetId: entry.datasetId, label, isNew: true, added: [...next.values()].map(trainLabel), removed: [], changed: [] })
      continue
    }
    const old = await readDatasetNode(uid, "trains", entry.datasetId)
    const added = []
    const removed = []
    const changed = []
    for (const [id, train] of next) {
      if (!old[id]) added.push(trainLabel(train))
      else {
        const changes = describeTrainChanges(old[id], train)
        if (changes.length) changed.push({ label: trainLabel(train), changes })
      }
    }
    for (const [id, train] of Object.entries(old)) {
      if (!next.has(id)) removed.push(trainLabel(train))
    }
    result.push({ datasetId: entry.datasetId, label, isNew: false, added, removed, changed })
  }
  return result
}

function trainLabel(train) {
  const dir = DIRECTION_LABEL[train?.direction] || ""
  const first = stationRows(train)[0]
  return [train?.trainNo, dir, train?.type, first ? `${first.name} ${clockText(rowTime(first))}発` : ""].filter(Boolean).join(" ")
}

