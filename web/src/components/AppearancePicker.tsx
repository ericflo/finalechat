import {
  accents, chatSizes, inboxDensities, setAccent, setAppearance, setChatSize, setInboxDensity,
  useAccent, useAppearance, useChatSize, useInboxDensity,
} from "../lib/appearance";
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
  const accent = useAccent();
  const currentSize = useChatSize();
  const density = useInboxDensity();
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
      <div className="appearance-row accent-picker">
        <div>Accent <span>{accent}</span></div>
        <div className="accent-choices" role="radiogroup" aria-label="Accent color">
          {accents.map(color => (
            <label key={color} data-accent={color} title={color}>
              <input type="radio" name="accent" value={color} aria-label={color} checked={accent === color}
                onChange={() => {
                  if (!setAccent(color)) toast("Accent changed for this tab only. Browser storage is unavailable.");
                }} />
              <span>{accent === color && <IconCheck aria-hidden />}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="appearance-row chat-size-picker">
        <div>Chat text <span>{currentSize.label}</span></div>
        <div className="appearance-options chat-sizes" role="radiogroup" aria-label="Chat text size">
          {chatSizes.map(size => (
            <label key={size.label} title={size.label}>
              <input type="radio" name="chat-size" value={size.label} aria-label={size.label} checked={currentSize === size}
                onChange={() => {
                  if (!setChatSize(size)) toast("Chat text changed for this tab only. Browser storage is unavailable.");
                }} />
              <span aria-hidden style={{ fontSize: size.pixels }}>Aa</span>
            </label>
          ))}
        </div>
      </div>
      <div className="appearance-row inbox-density">
        <div>Inbox rows</div>
        <div className="appearance-options" role="radiogroup" aria-label="Inbox rows">
          {inboxDensities.map(rows => (
            <label key={rows}>
              <input type="radio" name="density" value={rows} checked={rows === density}
                onChange={() => {
                  if (!setInboxDensity(rows)) toast("Inbox rows changed for this tab only. Browser storage is unavailable.");
                }} />
              <svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
                {rows === "Detailed" ? <>
                  <path d="M2 2h10M2 11h8" />
                  <path opacity=".6" d="M2 6h14M2 15h14" />
                </> : <path d="M2 2h14M2 6.5h14M2 11h14M2 15.5h14" />}
              </svg>
              {rows}
            </label>
          ))}
        </div>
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
