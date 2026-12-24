// An on/off switch that takes effect right away. The words beside it say the
// current state, so it is clear without the colour.
export default function Switch({ checked, onChange, label, on, off, disabled }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      className="toggle" onClick={() => onChange(!checked)}
    >
      <span className="toggle-track" />
      <span className="toggle-text">{checked ? on : off}</span>
    </button>
  );
}
