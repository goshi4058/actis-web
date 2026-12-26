import { METHODS } from "../../event/assign"

// 行路の決め方。主催者が使うものを選ぶ（いくつでも同時に使える。最低1つ）
function MethodsField({ value, onChange, disabled = false }) {
  const count = METHODS.filter(method => value[method.key]).length
  return (
    <fieldset className="event-modes three wide" disabled={disabled}>
      <legend>行路の決め方（使うものを選ぶ）</legend>
      {METHODS.map(({ key, label, note }) => (
        <label key={key}>
          <input
            type="checkbox"
            checked={value[key]}
            disabled={value[key] && count === 1}
            onChange={event => onChange({ ...value, [key]: event.target.checked })}
          />
          <span><b>{label}</b><small>{note}</small></span>
        </label>
      ))}
    </fieldset>
  )
}

export default MethodsField
