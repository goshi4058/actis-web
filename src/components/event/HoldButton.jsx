import { useEffect, useRef, useState } from "react"

// 長押しで実行するボタン（誤操作防止）。キーボードでは Enter・スペースの長押し
function HoldButton({ seconds = 2, onHold, disabled, className = "", children }) {
  const [holding, setHolding] = useState(false)
  const timer = useRef(null)
  const stop = () => {
    if (timer.current) timer.current.view.clearTimeout(timer.current.id)
    timer.current = null
    setHolding(false)
  }
  useEffect(() => () => { if (timer.current) timer.current.view.clearTimeout(timer.current.id) }, [])
  const start = event => {
    if (disabled || timer.current || (event.button !== undefined && event.button > 0)) return
    const view = event.currentTarget.ownerDocument.defaultView || window
    setHolding(true)
    timer.current = { view, id: view.setTimeout(() => { stop(); onHold() }, seconds * 1000) }
  }
  const isKey = event => event.key === "Enter" || event.key === " "

  return (
    <button
      type="button"
      className={`crew-hold ${holding ? "is-holding" : ""} ${className}`}
      style={{ "--hold": `${seconds}s` }}
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={event => event.preventDefault()}
      onKeyDown={event => { if (isKey(event) && !event.repeat) { event.preventDefault(); start(event) } }}
      onKeyUp={event => { if (isKey(event)) stop() }}
      onBlur={stop}
    >
      <span className="crew-hold-fill" aria-hidden="true" />
      <span className="crew-hold-label">{children}</span>
    </button>
  )
}

export default HoldButton
