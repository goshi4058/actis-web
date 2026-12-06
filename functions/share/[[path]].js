// 共有ダイヤの URL（/share/:shareId/...）を Discord や X に貼ったときのカードを、ダイヤごとの内容にする。
// ページ本体は今までどおり SPA（index.html）。リンクの読み取りに来たクローラーにだけ、
// index.html の OGP タグをダイヤ名入りに書き換えて返す（ふつうの閲覧では Firebase を読まない）。

const DATABASE_URL = "https://oud2-to-staf-default-rtdb.asia-southeast1.firebasedatabase.app"

// リンクのプレビューを作りに来るクローラー（Discordbot・Twitterbot など）
const CRAWLER = /bot\b|bot\/|crawler|spider|facebookexternalhit|embedly|preview|whatsapp|line-poker|skypeuripreview/i

const SHARE_ID = /^[A-Za-z0-9_-]{1,64}$/

// /share/:shareId/<ここ> → 画面の名前
const PAGE_NAMES = {
  "": "",
  trains: "運用一覧",
  timetable: "駅時刻表",
  board: "駅発車標",
  lines: "路線一覧",
  diagram: "ダイヤグラム",
  staff: "スタフ",
}

async function readField(databaseUrl, shareId, field) {
  const url = `${databaseUrl}/sharedDatasets/${shareId}/dataset/${field}.json`
  const response = await fetch(url, { signal: AbortSignal.timeout(2500) })
  if (!response.ok) return null
  const value = await response.json()
  return typeof value === "string" && value.trim() ? value.trim() : null
}

// navConfig.js の datasetLabel と同じ並び（name → fileName → railwayName、複数ダイヤなら「· ダイヤ名」）
async function readDatasetLabel(databaseUrl, shareId) {
  const [name, fileName, railwayName, diaName] = await Promise.all(
    ["name", "fileName", "railwayName", "diaName"].map(field => readField(databaseUrl, shareId, field).catch(() => null))
  )
  const base = name || fileName || railwayName
  if (!base) return null
  return diaName ? `${base} · ${diaName}` : base
}

function setContent(content) {
  return { element(element) { element.setAttribute("content", content) } }
}

export async function onRequest(context) {
  const response = await context.next()

  const userAgent = context.request.headers.get("user-agent") || ""
  const type = response.headers.get("content-type") || ""
  if (context.request.method !== "GET" || !CRAWLER.test(userAgent) || !type.includes("text/html")) {
    return response
  }

  const segments = Array.isArray(context.params.path) ? context.params.path : []
  const [shareId, page = ""] = segments
  if (!shareId || !SHARE_ID.test(shareId)) return response

  let label = null
  try {
    label = await readDatasetLabel(context.env.FIREBASE_DATABASE_URL || DATABASE_URL, shareId)
  } catch {
    return response
  }
  if (!label) return response // 共有が停止された・存在しない → いつものカードのまま

  const pageName = PAGE_NAMES[page] ?? ""
  const title = pageName ? `${pageName}｜${label}｜ACTIS 共有ダイヤ` : `${label}｜ACTIS 共有ダイヤ`
  const description = pageName
    ? `ACTIS で共有されたダイヤ「${label}」の${pageName}です。ログインしなくても見られます。`
    : `ACTIS で共有されたダイヤ「${label}」です。駅時刻表・駅発車標・運用一覧・路線一覧・スタフを、ログインしなくても見られます。`
  const origin = new URL(context.request.url).origin
  const pageUrl = new URL(context.request.url)
  pageUrl.search = ""

  return new HTMLRewriter()
    .on("title", { element(element) { element.setInnerContent(title) } })
    .on('meta[name="description"]', setContent(description))
    .on('meta[property="og:title"]', setContent(title))
    .on('meta[property="og:description"]', setContent(description))
    .on('meta[property="og:image"]', setContent(`${origin}/brand/ogp.png`))
    .on("head", {
      element(element) {
        element.append(`<meta property="og:url" content="${pageUrl.href.replace(/"/g, "&quot;")}" />`, { html: true })
      },
    })
    .transform(response)
}
