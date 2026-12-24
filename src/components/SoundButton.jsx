import Icon from './Icon.jsx';

// Turns the alert sound of a screen on and off; `sound` is from useAlertSound.
export default function SoundButton({ sound, className = '' }) {
  const label = !sound.on ? 'เสียงปิดอยู่' : sound.waiting ? 'แตะเพื่อเปิดเสียง' : 'เสียงเปิดอยู่';
  return (
    <button
      type="button" className={`btn ghost sound-btn ${sound.waiting ? 'waiting' : ''} ${className}`}
      aria-pressed={sound.on && !sound.waiting} aria-label={`เสียงเตือน: ${label}`} title={`เสียงเตือน: ${label}`}
      onClick={sound.toggle}
    >
      <Icon name={sound.on ? 'sound' : 'muted'} /><span className="desktop-text">{label}</span>
    </button>
  );
}
