// OUD2 を解析した結果（parseOud2 の戻り値の配列）から、
// Firebase に書き込む内容（multi-path update 用のオブジェクト）を作る。
// OUD2アップロードとサンプルダイヤの追加で共通に使う。

export function buildDatasetUpdates(uid, datasets, options = {}) {
  const datasetId = options.datasetId || `dataset_${Date.now()}`
  const now = options.now ?? Date.now()

  // ---------- 列車 ----------
  const trainData = {}
  let trainCount = 0

  for (const dataset of datasets) {
    for (const direction of ["Kudari", "Nobori"]) {
      const trains = dataset?.trains?.[direction] || []
      for (const train of trains) {
        if (!train?.trainNo) {
          continue
        }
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
          operationTurnback: train.operationTurnback || null,
        }
        // 循環参照防止
        delete trainForFirebase.nextTrain
        delete trainForFirebase.previousTrain

        trainData[trainId] = trainForFirebase
        trainCount++
      }
    }
  }

  // ---------- 路線 ----------
  const lineData = {}
  for (const dataset of datasets) {
    const stations = Array.isArray(dataset?.stations) ? dataset.stations : []
    const railwayName = dataset?.railwayName || dataset?.fileName || "路線"
    const lineKey = `${datasetId}_` + String(railwayName).replace(/[.#$/[\]]/g, "_")
    lineData[lineKey] = {
      name: railwayName,
      fileName: dataset?.fileName || "",
      stations,
      railwayName: dataset?.railwayName || "",
      downAlias: dataset?.downAlias || "",
      upAlias: dataset?.upAlias || "",
      datasetId,
      updatedAt: now,
    }
  }

  // ---------- データセット ----------
  const updates = {
    [`users/${uid}/datasets/${datasetId}`]: {
      name: options.name || datasets[0]?.fileName || datasets[0]?.railwayName || "名称未設定ダイヤ",
      files: datasets,
      fileCount: datasets.length,
      railwayName: datasets.map(dataset => dataset?.railwayName).filter(Boolean).join(" / "),
      kudariCount: datasets.reduce((sum, dataset) => sum + (dataset?.trains?.Kudari?.length || 0), 0),
      noboriCount: datasets.reduce((sum, dataset) => sum + (dataset?.trains?.Nobori?.length || 0), 0),
      uploadedAt: options.uploadedAt ?? now,
      createdAt: options.uploadedAt ?? now,
      updatedAt: now,
      uploadedBy: uid,
      ...(options.extra || {}),
    },
  }

  Object.entries(trainData).forEach(([trainId, train]) => {
    updates[`users/${uid}/trains/${trainId}`] = train
  })
  Object.entries(lineData).forEach(([lineId, line]) => {
    updates[`users/${uid}/lines/${lineId}`] = line
  })

  return { datasetId, updates, trainCount, trainData }
}
