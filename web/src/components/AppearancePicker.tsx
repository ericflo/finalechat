import { setAppearance, useAppearance } from "../lib/appearance";
import { toast } from "../lib/store";
import { IconCheck } from "./Icons";
import "./appearance.css";

const choices = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

export function AppearancePicker() {
  const current = useAppearance();
  return (
    <section aria-labelledby="appearance">
      <h2 className="section-title" id="appearance">Appearance <span>On this device</span></h2>
      <div className="theme-choices" role="radiogroup" aria-labelledby="appearance">
        {choices.map(({ value, label }) => (
          <label key={value}>
            <input type="radio" name="appearance" value={value} checked={value === current} onChange={() => {
              if (!setAppearance(value)) toast("Appearance changed for this tab only. Browser storage is unavailable.");
            }} />
            <span className={`theme-example ${value}`} aria-hidden="true">
              {value !== "dark" && <Preview theme="light" />}
              {value !== "light" && <Preview theme="dark" />}
            </span>
            <span className="theme-label">{label}</span>
            {value === current && <span className="theme-selected"><IconCheck aria-hidden /></span>}
          </label>
        ))}
      </div>
    </section>
  );
}

/** Tiny conversation using the same palette as an actual thread. */
function Preview({ theme }: { theme: "light" | "dark" }) {
  return (
    <span className={`theme-preview ${theme}`}>
      <span className="preview-received" />
      <span className="preview-sent" />
    </span>
  );
}
