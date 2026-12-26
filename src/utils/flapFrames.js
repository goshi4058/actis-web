// パタパタのコマ（種別・行先の札）の設定
//
// 保存先: datasets/{datasetId}/boardSettings/flap = { type: [コマ], dest: [コマ] }（並び順どおり。変えていなければなし）
//   コマ: { key, label?, bg?, fg?, extra? }
//   key は種別名・行先の駅名。label は札に書く文字（なければ key）。
//   extra は、どの列車も使わない飾りのコマ（めくれる途中にだけ出る）
import { deckOf } from "./flapDeck.js"

export const FLAP_KINDS = ["type", "dest"]
export const FLAP_BLACK = "#0c0e0f"
export const FLAP_WHITE = "#f3f3ec"
const HEX = /^#[0-9a-f]{6}$/i

function cleanFrames(saved) {
  const seen = new Set()
  return (Array.isArray(saved) ? saved : Object.values(saved || {})).flatMap(item => {
    const key = String(item?.key ?? "")
    if (!key || seen.has(key)) return []
    seen.add(key)
    const frame = { key }
    if (item.label !== undefined && item.label !== null) frame.label = String(item.label).slice(0, 20)
    if (HEX.test(item.bg || "")) frame.bg = item.bg
    if (HEX.test(item.fg || "")) frame.fg = item.fg
    if (item.extra) frame.extra = true
    return [frame]
  })
}

export function flapFramesOf(settings) {
  return Object.fromEntries(FLAP_KINDS.map(kind => [kind, cleanFrames(settings?.flap?.[kind])]))
}

/** 設定画面に並べるコマ。まだ変えていなければダイヤの順、変えたあとで増えた種別・行先は最後に足す */
export function withMissing(frames, keys) {
  const known = new Set(frames.map(frame => frame.key))
  return [...frames, ...deckOf(keys).slice(1).filter(key => !known.has(key)).map(key => ({ key }))]
}

export const frameLabel = frame => (frame.label?.trim() ? frame.label : frame.extra ? "" : frame.key)

/**
 * 発車標で使う札の並びと見た目。
 * stationKeys: その駅を出る列車の種別・行先。autoStyles: 種別の色など、設定がないときの色
 * コマの設定がなければその駅で使う札だけ、あれば設定した全部のコマを、設定した順に入れる
 */
export function flapDeck(frames, stationKeys, autoStyles = {}) {
  const list = withMissing(frames.filter(frame => frameLabel(frame)), stationKeys)
  const labels = {}
  const styles = { ...autoStyles }
  for (const frame of list) {
    labels[frame.key] = frameLabel(frame)
    if (frame.bg || frame.fg) {
      styles[frame.key] = {
        color: frame.fg || styles[frame.key]?.color || FLAP_WHITE,
        backgroundColor: frame.bg || styles[frame.key]?.backgroundColor || FLAP_BLACK,
      }
    }
  }
  return { deck: deckOf(list.map(frame => frame.key)), labels, styles }
}
