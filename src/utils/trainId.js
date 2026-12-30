// 列車のID（users/{uid}/trains の下のキー）
//
// Firebase のキーには . # $ [ ] / が使えない。列車番号にこれらがあると、
// アップロード全体が失敗する（/ だけは通るが、別の階層に入って列車が消える）ので、全角に置き換える。
const FULL_WIDTH = { ".": "．", "#": "＃", $: "＄", "[": "［", "]": "］", "/": "／" }

export function trainNoKey(trainNo) {
  return String(trainNo ?? "").trim().replace(/[.#$[\]/]/g, char => FULL_WIDTH[char])
}

export function trainIdOf(datasetId, direction, trainNo) {
  return `${datasetId}_${direction}_${trainNoKey(trainNo)}`
}

/** 列車のIDを分ける。形が違えば null */
export function parseTrainId(id) {
  const match = /^(.+)_(Kudari|Nobori)_(.+)$/.exec(String(id || ""))
  return match ? { datasetId: match[1], direction: match[2], numberKey: match[3] } : null
}

/** Firebase のキーに使えるか（使えない文字のまま読むと例外になる） */
export function isValidKey(key) {
  return Boolean(key) && !/[.#$[\]/]/.test(key)
}
