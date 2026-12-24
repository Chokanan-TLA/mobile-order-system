import Button from './Button.jsx';

// Turns the alert sound of a screen on and off; `sound` is from useAlertSound.
export default function SoundButton({ sound, onlyIcon = false }) {
  const label = !sound.on ? 'เสียงปิดอยู่' : sound.waiting ? 'แตะเพื่อเปิดเสียง' : 'เสียงเปิดอยู่';
  return (
    <Button
      kind="ghost" icon={sound.on ? 'bell' : 'muted'} className={`sound-btn ${onlyIcon ? 'only-icon' : ''} ${sound.waiting ? 'waiting' : ''}`}
      aria-pressed={sound.on && !sound.waiting} aria-label={`เสียงเตือน: ${label}`} title={`เสียงเตือน: ${label}`}
      onClick={sound.toggle}
    >
      {!onlyIcon && <span className="desktop-text">{label}</span>}
    </Button>
  );
}
