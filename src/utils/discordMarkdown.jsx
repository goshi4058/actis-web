// Discord の更新お知らせ（.github/update-notes/v*.md）を画面に出すための小さな Markdown 表示
// 対応: **太字** *斜体* __下線__ ~~取り消し~~ `コード` [文字](URL) 生のURL、# 見出し、- / * / 1. の箇条書き（字下げで入れ子）、
// 1行まるごと太字の行は小見出しとして扱う。HTML は使わず React の要素だけで組み立てる（文章中の < > はそのまま表示）

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<>()]+)/g

function renderInline(text, keyBase) {
  const parts = []
  let last = 0
  let index = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const token = match[0]
    const key = `${keyBase}-${index++}`
    if (token.startsWith("**")) {
      parts.push(<strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>)
    } else if (token.startsWith("__")) {
      parts.push(<u key={key}>{renderInline(token.slice(2, -2), key)}</u>)
    } else if (token.startsWith("~~")) {
      parts.push(<s key={key}>{renderInline(token.slice(2, -2), key)}</s>)
    } else if (token.startsWith("`")) {
      parts.push(<code key={key}>{token.slice(1, -1)}</code>)
    } else if (token.startsWith("[")) {
      const label = token.slice(1, token.indexOf("]("))
      const url = token.slice(token.indexOf("](") + 2, -1)
      parts.push(<a key={key} href={url} target="_blank" rel="noopener noreferrer">{label}</a>)
    } else if (token.startsWith("http")) {
      parts.push(<a key={key} href={token} target="_blank" rel="noopener noreferrer">{token}</a>)
    } else {
      parts.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>)
    }
    last = match.index + token.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

const LIST_ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/
const HEADING = /^(#{1,3})\s+(.*)$/
const WHOLE_BOLD = /^\*\*([^*]+)\*\*$/

// 箇条書きの行（字下げ付き）を入れ子のリストにする
function buildList(items, keyBase) {
  const root = { children: [], indent: -1 }
  const stack = [root]
  items.forEach(item => {
    while (stack.length > 1 && item.indent <= stack[stack.length - 1].indent) stack.pop()
    const node = { ...item, children: [] }
    stack[stack.length - 1].children.push(node)
    stack.push(node)
  })

  const render = (nodes, depth) => {
    const ordered = nodes[0]?.ordered
    const Tag = ordered ? "ol" : "ul"
    return (
      <Tag key={`${keyBase}-${depth}-${nodes[0]?.line}`}>
        {nodes.map(node => (
          <li key={`${keyBase}-li-${node.line}`}>
            {renderInline(node.text, `${keyBase}-${node.line}`)}
            {node.children.length > 0 && render(node.children, depth + 1)}
          </li>
        ))}
      </Tag>
    )
  }
  return render(root.children, 0)
}

export function renderDiscordMarkdown(source) {
  const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n")
  const blocks = []
  let paragraph = []
  let list = []

  const flushParagraph = () => {
    if (paragraph.length === 0) return
    const key = `p-${blocks.length}`
    blocks.push(
      <p key={key}>
        {paragraph.flatMap((line, i) => (i === 0 ? renderInline(line, `${key}-${i}`) : [<br key={`${key}-br-${i}`} />, ...renderInline(line, `${key}-${i}`)]))}
      </p>
    )
    paragraph = []
  }

  const flushList = () => {
    if (list.length === 0) return
    blocks.push(buildList(list, `l-${blocks.length}`))
    list = []
  }

  lines.forEach((raw, lineNo) => {
    const line = raw.replace(/\s+$/, "")
    if (!line.trim()) {
      flushParagraph()
      flushList()
      return
    }
    const listMatch = line.match(LIST_ITEM)
    if (listMatch) {
      flushParagraph()
      list.push({ indent: listMatch[1].replace(/\t/g, "  ").length, ordered: /\d/.test(listMatch[2]), text: listMatch[3], line: lineNo })
      return
    }
    const heading = line.match(HEADING)
    const wholeBold = line.trim().match(WHOLE_BOLD)
    if (heading || wholeBold) {
      flushParagraph()
      flushList()
      const text = heading ? heading[2] : wholeBold[1]
      blocks.push(<p className="st-md-head" key={`h-${lineNo}`}>{renderInline(text, `h-${lineNo}`)}</p>)
      return
    }
    flushList()
    paragraph.push(line)
  })
  flushParagraph()
  flushList()
  return blocks
}
