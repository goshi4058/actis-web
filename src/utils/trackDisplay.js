// 番線の表示名。trackIdx は駅の番線の一覧（tracks）の番号（古いファイルでは1から数えていることもある）か、番線の名前
export function getTrackDisplay(station, trackIdx) {
  if (trackIdx === "" || trackIdx === null || trackIdx === undefined) return ""
  const tracks = Array.isArray(station?.tracks) ? station.tracks : []; if (!tracks.length) return ""
  const raw = String(trackIdx).trim(); if (!raw) return ""
  const numeric = /^-?\d+$/.test(raw) ? Number(raw) : NaN
  if (Number.isInteger(numeric)) {
    if (numeric >= 0 && numeric < tracks.length && String(tracks[numeric] ?? "").trim() !== "") return String(tracks[numeric]).trim()
    const oneBased = numeric - 1
    if (oneBased >= 0 && oneBased < tracks.length && String(tracks[oneBased] ?? "").trim() !== "") return String(tracks[oneBased]).trim()
  }
  const exact = tracks.find(value => String(value ?? "").trim() === raw)
  return exact !== undefined ? String(exact).trim() : ""
}
