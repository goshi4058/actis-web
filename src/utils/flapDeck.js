// パタパタ（反転フラップ式）の発車標: 札の並びと、めくる順番

/** 札の並び。先頭は無地。重複を除いて、出てきた順に並べる */
export function deckOf(values) {
  return ["", ...new Set(values.map(value => String(value ?? "")).filter(Boolean))]
}

export const DIGIT_DECK = deckOf([..."0123456789"])

/**
 * いまの札から目的の札まで、順にめくる札（目的の札で終わる）。
 * 札の種類が多いと止まるまで長くなりすぎるので、最大 max 枚にする（途中を飛ばす）
 */
export function flipPath(deck, current, target, max = 12) {
  if (current === target) return []
  const goal = deck.indexOf(target)
  if (goal < 0) return [target]
  const start = deck.indexOf(current)
  const steps = (goal - start + deck.length) % deck.length || deck.length
  const path = Array.from({ length: steps }, (_, i) => deck[(start + 1 + i + deck.length) % deck.length])
  if (path.length <= max) return path
  const head = Math.floor(max / 2)
  return [...path.slice(0, head), ...path.slice(path.length - (max - head))]
}
