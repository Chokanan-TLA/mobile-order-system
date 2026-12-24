import Icon from './Icon.jsx';

// Every button of the app. `kind`:
//   primary    the one main thing to do on a screen or in a window
//   secondary  what else can be done there
//   ghost      should get little attention: signing out, taking something off
//   danger     deletes or cancels for good; only in the dialog that asks first
// While `loading` it shows that it is busy and does nothing when pressed. It is
// not `disabled` then, because that would take the keyboard focus away from it.
// Links that look like buttons use the same classes: "btn secondary".
export default function Button({ kind = 'secondary', icon, loading = false, className = '', onClick, children, ...button }) {
  return (
    <button
      type="button" className={`btn ${kind} ${className}`}
      aria-busy={loading || undefined} aria-disabled={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      {...button}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
