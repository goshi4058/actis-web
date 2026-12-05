// TrACTIS: .oud / .oud2 ファイルを読み込む
// 旧 OuDia の .oud は Shift_JIS が多いので、UTF-8 で読めなければ Shift_JIS で読み直す。
// 形式は拡張子ではなく先頭の FileType= で見分ける（OuDiaSecond も .oud で保存できるため）。

import parseOud2 from "../parser/oud2Parser.js"

function decodeText(buffer) {
  const bytes = new Uint8Array(buffer)
  // BOM 付き UTF-8
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "UTF-8" }
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" }
  } catch {
    return { text: new TextDecoder("shift_jis").decode(bytes), encoding: "Shift_JIS" }
  }
}

export async function hashBytes(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer)
  return Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, "0")).join("").slice(0, 8)
}

export function detectFileType(text) {
  const match = String(text).match(/^\s*FileType=(.*)$/m)
  const fileType = match ? match[1].trim() : ""
  let kind = "unknown"
  if (/^OuDiaSecond/i.test(fileType)) kind = "oudiasecond"
  else if (/^OuDia/i.test(fileType)) kind = "oudia"
  return { fileType, kind }
}

// ArrayBuffer から読み込む（File を使わないテストでも使えるように分けておく）
export async function readOudBuffer(buffer, fileName = "") {
  const { text, encoding } = decodeText(buffer)
  const { fileType, kind } = detectFileType(text)
  if (kind === "unknown") {
    throw new Error("OuDia のファイルとして読めませんでした（FileType が見つかりません）")
  }
  const parsed = parseOud2(text, fileName)
  const hash = await hashBytes(buffer)
  const trains = [...parsed.trains.Kudari, ...parsed.trains.Nobori]
  return {
    fileName,
    hash,
    encoding,
    fileType,
    kind,
    text,
    parsed,
    summary: {
      railwayName: parsed.railwayName,
      stationCount: parsed.stations.length,
      diagramCount: parsed.diagrams.length,
      trainCount: trains.filter(train => train.stations?.length).length,
      diagrams: parsed.diagrams.map(diagram => ({
        index: diagram.index,
        name: diagram.name || `ダイヤ${diagram.index + 1}`,
        trainCount: trains.filter(train => train.diaIndex === diagram.index && train.stations?.length).length,
      })),
    },
  }
}

export async function readOudFile(file) {
  const buffer = await file.arrayBuffer()
  return readOudBuffer(buffer, file.name)
}
