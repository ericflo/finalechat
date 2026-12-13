import { useEffect, useState } from "react";
import { IconCheck } from "./Icons";

type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  busy: boolean;
  creating?: boolean;
};

export function PasswordField({ id, label, value, onChange, busy, creating = false }: Props) {
  const [revealed, setRevealed] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const longEnough = value.length >= 10;
  const toggle = (revealed ? "Hide " : "Show ") + label.toLowerCase();
  const checkCaps = (e: React.KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState("CapsLock"));
  useEffect(() => { if (busy) setRevealed(false); }, [busy]);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="auth-password">
        <input id={id} type={revealed && !busy ? "text" : "password"} autoComplete={creating ? "new-password" : "current-password"}
          autoCapitalize="none" autoCorrect="off" spellCheck={false} required minLength={creating ? 10 : undefined}
          value={value} onChange={e => onChange(e.target.value)} readOnly={busy} aria-describedby={id + "-help"}
          onKeyDown={checkCaps} onKeyUp={checkCaps} onBlur={() => setCapsLock(false)} />
        <button type="button" aria-label={toggle} disabled={busy} onMouseDown={e => e.preventDefault()}
          onClick={() => setRevealed(!revealed)}>{revealed ? "Hide" : "Show"}</button>
      </div>
      <div id={id + "-help"} className="help password-help" role="status">
        {creating && <span className={longEnough ? "met" : ""}>{longEnough && <IconCheck aria-hidden />}At least 10 characters</span>}
        {capsLock && <strong>Caps Lock is on</strong>}
      </div>
    </div>
  );
}
