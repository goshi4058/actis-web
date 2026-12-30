// 短い形（trainCodec.js の v: 2）で保存してよい場所か。
//
// 短い形は 0.3.2 より前の ACTIS では読めない。ブランチのプレビュー（*.actis-web.pages.dev）は本番と同じ
// データにつながるので、そこから短い形で書くと、公開中の古い版でそのダイヤが開けなくなる。
// 公開中のサイト・β版・手元の開発だけにする（読む方は、どこでも両方の形を読める）。
export function canSavePacked() {
  if (typeof __ACTIS_BETA__ !== "undefined" && __ACTIS_BETA__) return true
  const host = typeof location === "undefined" ? "" : location.hostname
  return host === "actis-web.com" || host === "www.actis-web.com" || host === "localhost" || host === "127.0.0.1"
}
