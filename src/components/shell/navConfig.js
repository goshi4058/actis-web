import { eventIdOf, sharePath } from "../../context/ShareContext"

// サイドバーとコマンドパレットで共有するナビゲーション定義
// key: 「G → key」で移動するショートカット
// admin: 管理者のみ表示
// beta: 管理者とβユーザーのみ表示
export const NAV_GROUPS = [
  {
    label: "概要",
    items: [
      { path: "/", label: "ACTISとは", icon: "info", end: true },
      { path: "/dashboard", label: "ダッシュボード", icon: "home", key: "h" },
      { path: "/tools", label: "ツール", icon: "flask" },
    ],
  },
  {
    label: "閲覧",
    items: [
      { path: "/timetable", label: "駅時刻表", icon: "clock", key: "t" },
      { path: "/board", label: "駅発車標", icon: "board", key: "b" },
      { path: "/trains", label: "運用一覧", icon: "train", key: "o" },
      { path: "/lines", label: "路線一覧", icon: "route", key: "l" },
      { path: "/diagram", label: "ダイヤグラム", icon: "chart" },
    ],
  },
  {
    label: "乗務",
    items: [
      { path: "/staff", label: "スタフ", icon: "staff", tag: "β", beta: true, end: true },
      { path: "/roster", label: "行路組み立て", icon: "users", tag: "β", beta: true },
    ],
  },
  {
    label: "運転会",
    beta: true,
    items: [
      { path: "/events", label: "運転会", icon: "flag", key: "e", tag: "β", beta: true },
    ],
  },
  {
    label: "データ",
    items: [
      { path: "/datasets", label: "ダイヤ管理", icon: "db", key: "d" },
      { path: "/fleet", label: "編成表", icon: "train", key: "f" },
      { path: "/display-settings", label: "表示の設定", icon: "edit" },
      { path: "/upload", label: "OUD2アップロード", icon: "upload", key: "u" },
    ],
  },
  {
    label: "管理",
    admin: true,
    items: [
      { path: "/admin", label: "管理センター", icon: "shield", tag: "管理", admin: true },
      { path: "/dev/crew-route", label: "行路自動生成", icon: "flask", tag: "実験", admin: true },
      { path: "/dev/coupling-experiment", label: "増解結解析", icon: "flask", tag: "実験", admin: true },
      { path: "/dev/tractis", label: "TrACTIS（テスト版）", icon: "flask", tag: "実験", admin: true },
    ],
  },
]

export function visibleNavGroups(isAdmin, isBeta = false) {
  const canSee = item => (isAdmin || !item.admin) && (isAdmin || isBeta || !item.beta)
  return NAV_GROUPS
    .filter(canSee)
    .map(group => ({
      ...group,
      items: group.items.filter(canSee),
    }))
    .filter(group => group.items.length > 0)
}

export function datasetLabel(dataset) {
  if (!dataset) {
    return "データセット未選択"
  }
  const base = dataset.name || dataset.fileName || dataset.railwayName || dataset.id
  return dataset.diaName ? `${base} · ${dataset.diaName}` : base
}

// 同じファイルから分けて取り込んだダイヤ（groupId が同じデータセット）を並び順で返す
export function datasetSiblings(datasets, dataset) {
  if (!dataset?.groupId || !Array.isArray(datasets)) return []
  return datasets
    .filter(item => item.groupId === dataset.groupId)
    .sort((a, b) => Number(a.groupOrder ?? a.diaIndex ?? 0) - Number(b.groupOrder ?? b.diaIndex ?? 0))
}

// 共有ダイヤを見ているときのメニュー（閲覧だけ。行路組み立てなど書き換える機能は出さない）
// path は /share/:shareId からの相対
export const SHARE_NAV_ITEMS = [
  { path: "", label: "共有ダイヤの概要", icon: "info", end: true },
  { path: "/timetable", label: "駅時刻表", icon: "clock", key: "t" },
  { path: "/board", label: "駅発車標", icon: "board", key: "b" },
  { path: "/trains", label: "運用一覧", icon: "train", key: "o" },
  { path: "/lines", label: "路線一覧", icon: "route", key: "l" },
  { path: "/diagram", label: "ダイヤグラム", icon: "chart" },
  { path: "/staff", label: "行路・スタフ", icon: "staff", end: true },
]

export function shareNavGroups(shareId) {
  const base = sharePath(shareId)
  const isEvent = Boolean(eventIdOf(shareId))
  return [
    {
      label: isEvent ? "運転会" : "共有ダイヤ",
      items: SHARE_NAV_ITEMS.map(item => ({
        ...item,
        path: `${base}${item.path}`,
        label: isEvent && !item.path ? "運転会の概要" : item.label,
      })),
    },
  ]
}
