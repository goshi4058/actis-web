import { useEffect } from "react"

const HREF = "https://fonts.googleapis.com/css2?family=BIZ+UDGothic:wght@400;700&family=BIZ+UDPGothic:wght@400;700&display=swap"

// BIZ UD ゴシックは、使うページ（スタフ・トップページ・お知らせなど）を開いたときだけ読み込む
export function useBizFont() {
  useEffect(() => {
    if (document.querySelector("link[data-biz-font]")) return
    const link = document.createElement("link")
    link.rel = "stylesheet"
    link.href = HREF
    link.dataset.bizFont = ""
    document.head.append(link)
  }, [])
}
