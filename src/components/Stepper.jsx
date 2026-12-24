import Button from './Button.jsx';

// "- 2 +": how many of something.
export default function Stepper({ value, onChange, min = 0, max = 99 }) {
  return (
    <div className="stepper">
      <Button kind="ghost" icon="minus" className="only-icon" aria-label="ลด" onClick={() => onChange(Math.max(min, value - 1))} />
      <span>{value}</span>
      <Button kind="ghost" icon="plus" className="only-icon" aria-label="เพิ่ม" onClick={() => onChange(Math.min(max, value + 1))} />
    </div>
  );
}
