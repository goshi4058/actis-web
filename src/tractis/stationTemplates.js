// TrACTIS: 駅の配線のテンプレート（よくある形を1クリックで入れる）
// 向き: 0=下り・1=上り・2=上下兼用。種類: 0=ホーム・1=留置線

import { TRACK_DIR, TRACK_KIND } from "./trackProposal.js"

const D = TRACK_DIR.down
const U = TRACK_DIR.up
const B = TRACK_DIR.both
const P = TRACK_KIND.platform
const S = TRACK_KIND.stabling

function platform(name, dir, note = "") {
  return { name, dir, kind: P, note }
}

function stabling(name, capacity = 1) {
  return { name, dir: B, kind: S, capacity, note: "" }
}

export const STATION_TEMPLATES = [
  {
    id: "single",
    label: "1面1線（棒線）",
    hint: "単線の途中駅・終端",
    tracks: () => [platform("1", B)],
  },
  {
    id: "side2",
    label: "相対式2面2線",
    hint: "いちばんよくある途中駅",
    tracks: () => [platform("1", D), platform("2", U)],
  },
  {
    id: "island2",
    label: "島式1面2線",
    hint: "行き違い・途中駅",
    tracks: () => [platform("1", D), platform("2", U)],
  },
  {
    id: "three",
    label: "2面3線（中線は上下兼用）",
    hint: "待避・折返しのある駅",
    tracks: () => [platform("1", D, "主本線"), platform("2", B, "中線"), platform("3", U, "主本線")],
  },
  {
    id: "island4",
    label: "島式2面4線",
    hint: "緩急接続・待避駅",
    tracks: () => [platform("1", D, "副本線"), platform("2", D, "主本線"), platform("3", U, "主本線"), platform("4", U, "副本線")],
  },
  {
    id: "terminal2",
    label: "頭端式1面2線（終端）",
    hint: "行き止まりの終着駅",
    tracks: () => [platform("1", B, "折返し"), platform("2", B, "折返し")],
  },
  {
    id: "terminal3",
    label: "頭端式2面3線（終端）",
    hint: "本数の多い終着駅",
    tracks: () => [platform("1", B, "折返し"), platform("2", B, "折返し"), platform("3", B, "折返し")],
  },
  {
    id: "side2-stable",
    label: "相対式2面2線＋留置線1",
    hint: "夜間に1編成とめる駅",
    tracks: () => [platform("1", D), platform("2", U), stabling("留置1", 1)],
  },
  {
    id: "island4-stable",
    label: "島式2面4線＋留置線2",
    hint: "車庫が近い拠点駅",
    tracks: () => [platform("1", D, "副本線"), platform("2", D, "主本線"), platform("3", U, "主本線"), platform("4", U, "副本線"), stabling("留置1", 1), stabling("留置2", 1)],
  },
]

export function templateTracks(id) {
  return STATION_TEMPLATES.find(template => template.id === id)?.tracks() || null
}
