import { useCallback, useEffect, useState } from "react"

// 常に最前面に出る小窓（Document Picture-in-Picture。PC の Chrome・Edge など）。
// 使えないブラウザでは、ふつうの小さいウィンドウを開く（最前面にはならない）
export const canPin = () => "documentPictureInPicture" in window

function copyStyles(target) {
  for (const sheet of document.styleSheets) {
    try {
      const style = target.createElement("style")
      style.textContent = [...sheet.cssRules].map(rule => rule.cssText).join("\n")
      target.head.append(style)
    } catch {
      // ほかのサイトの CSS（Google Fonts など）は中を読めないので、リンクで読み込む
      if (!sheet.href) continue
      const link = target.createElement("link")
      link.rel = "stylesheet"
      link.href = sheet.href
      target.head.append(link)
    }
  }
}

export function useMiniWindow({ width, height, title }) {
  const [mini, setMini] = useState(null)

  const open = useCallback(async () => {
    const opened = canPin()
      ? await window.documentPictureInPicture.requestWindow({ width, height })
      : window.open("", "actis-crew-mini", `popup,width=${width},height=${height}`)
    if (!opened) throw new Error("小窓を開けませんでした。ポップアップがブロックされていないか確認してください。")
    opened.document.head.replaceChildren()
    opened.document.body.replaceChildren()
    copyStyles(opened.document)
    opened.document.title = title
    opened.document.documentElement.lang = "ja"
    opened.document.body.className = "crew-mini-body"
    opened.addEventListener("pagehide", () => setMini(current => (current === opened ? null : current)), { once: true })
    setMini(opened)
  }, [width, height, title])

  const close = useCallback(() => { mini?.close() }, [mini])
  // 元の画面を離れたら小窓も閉じる（中身は元の画面が描いているため）
  useEffect(() => () => { mini?.close() }, [mini])
  return { mini, open, close }
}
