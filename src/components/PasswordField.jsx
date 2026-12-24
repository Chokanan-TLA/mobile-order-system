import { useState } from 'react';

// A password that can be looked at while typing, instead of typing it twice.
// `isNew`: the browser may suggest one, otherwise it fills in the saved one.
export default function PasswordField({ label, isNew = false, value, onChange, input = {}, message }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label className="field">
        <span>{label}</span>
        <input
          type={shown ? 'text' : 'password'} autoComplete={isNew ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false}
          value={value} onChange={(e) => onChange(e.target.value)} {...input}
        />
      </label>
      {message}
      <label className="check small"><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />แสดงรหัสผ่าน</label>
    </div>
  );
}
