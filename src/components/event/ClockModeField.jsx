const MODES = [
  { value: "dia", label: "ダイヤの時刻から始める", note: "いつ始めても、ダイヤの開始時刻から進みます。例: 朝7時のダイヤを21時から走らせる" },
  { value: "real", label: "現実の時刻に合わせる", note: "いつも今の日本時間で動きます。例: 21時のダイヤをそのまま21時に走らせる" },
]

// 運転会の時計の種類を選ぶ
function ClockModeField({ value, onChange, disabled = false }) {
  return (
    <fieldset className="event-modes wide" disabled={disabled}>
      <legend>運転会の時計</legend>
      {MODES.map(mode => (
        <label key={mode.value}>
          <input type="radio" name="clockMode" value={mode.value} checked={value === mode.value} onChange={() => onChange(mode.value)} />
          <span><b>{mode.label}</b><small>{mode.note}</small></span>
        </label>
      ))}
    </fieldset>
  )
}

export default ClockModeField
