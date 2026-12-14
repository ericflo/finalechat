import { Fragment, useRef, useState, type ReactNode } from "react";
import { eagentSessionId } from "../lib/inbox";
import { updateThread } from "../lib/store";
import { fullDateTime } from "../lib/time";
import type { Thread } from "../lib/types";
import { CopyButton, Linkified, Sheet } from "./Common";
import { IconBranch, IconClock, IconClose, IconCoins, IconCpu, IconDown, IconEdit, IconFolder, IconLink, IconServer, IconTerminal } from "./Icons";
import "./thread-details.css";

type Field = {
  key: string;
  label: string;
  icon: typeof IconServer;
  alt?: string;
  compact?: (raw: string) => string;
};

// Only show the known session fields. Other metadata may belong to an
// integration, with its own meaning and its own controls.
const fields: Field[] = [
  { key: "host", alt: "hostname", label: "Host", icon: IconServer },
  { key: "cwd", label: "Working folder", icon: IconFolder, compact: path => path.split(/[\\/]/).filter(Boolean).pop() || path },
  { key: "project", label: "Project folder", icon: IconFolder },
  { key: "branch", label: "Branch", icon: IconBranch },
  { key: "model", label: "Model", icon: IconCpu, compact: name => name.split("/").pop() || name },
  { key: "cost_usd", label: "Cost (USD)", icon: IconCoins, compact: raw => {
    const cost = Number(raw);
    return Number.isFinite(cost) ? "$" + cost.toFixed(cost > 0 && cost < 1 ? 3 : 2) : raw;
  } },
  { key: "tokens", label: "Tokens", icon: IconCpu, compact: raw => {
    const n = Number(raw);
    return (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1000 ? (n / 1000).toFixed(0) + "k" : raw) + " tok";
  } },
];

function sessionFields({ meta }: Thread) {
  return fields.flatMap(field => {
    const value = meta[field.key] ?? (field.alt && meta[field.alt]);
    if ((typeof value !== "string" && typeof value !== "number") || value === "") return [];
    if (field.key === "project" && value === meta.cwd) return [];
    return [{ ...field, value: String(value) }];
  });
}

type Props = { thread: Thread; onRename: () => void };

export function overviewFields(thread: Thread, projectPath?: string) {
  // The byline already names the starting folder. Keep a different working
  // directory here. On phones the last folder can share a row with Files.
  const fields = sessionFields(thread).filter(c => c.key !== "project" || !thread.meta.cwd);
  const other = fields.filter(c => (c.key !== "project" && c.key !== "cwd") || c.value !== projectPath);
  return { fields, other };
}

type Overview = ReturnType<typeof overviewFields>;

export function BylineFields({ items }: { items: Overview["other"] }) {
  return items.map(({ key, value, compact, label, icon: Icon }) => (
    <span className="byline-field" key={key} title={label + " · " + value}>
      <Icon role="img" aria-label={label} />
      <bdi className={key === "branch" ? "branch-name" : undefined}>
        <bdi>{compact ? compact(value) : value}</bdi>
      </bdi>
    </span>
  ));
}

export function ThreadOverview({ thread, metadata, lead, mobileFiles, onRename, onDetails }: Props & {
  metadata: Overview; lead?: ReactNode; mobileFiles?: ReactNode; onDetails: () => void;
}) {
  const summary = thread.description || thread.summary;
  const { fields, other } = metadata;
  const galleryOnly = !!mobileFiles && !summary && !lead && !other.length;
  const items = galleryOnly ? fields : other;
  // Each pair opens the same details. Share one full-height tap target.
  const chips = [];
  for (let i = 0; i < items.length; i += 2) chips.push(items.slice(i, i + 2));
  if (!summary && !chips.length && !lead) return null;
  return (
    <div className="thread-overview" data-gallery-only={galleryOnly || undefined}>
      <div className="meta-strip">
        {lead}
        {summary && (
          <div className="thread-overview-summary">
            <div dir="auto" className="thread-overview-summary-text" onClick={onDetails} title="Read full summary">
              <Linkified text={summary} />
            </div>
            <button type="button" className="icon-btn" aria-label="Expand thread summary" onClick={onDetails}><IconDown aria-hidden /></button>
          </div>
        )}
        {chips.map(pair => {
          const label = pair.map(f => f.label + " · " + f.value).join("\n");
          return (
            <button type="button" key={pair[0]!.key} className="meta-chip" onClick={onDetails}
              title={label} aria-label={label} aria-haspopup="dialog">
              {pair.map(({ key, icon: Icon, value, compact }) => (
                <span key={key}><Icon aria-hidden /><bdi>{compact ? compact(value) : value}</bdi></span>
              ))}
            </button>
          );
        })}
        {summary && (
          <button type="button" className="icon-btn overview-edit" aria-label="Rename thread" title="Rename thread" onClick={onRename}>
            <IconEdit aria-hidden />
          </button>
        )}
      </div>
      {mobileFiles}
    </div>
  );
}

export function ThreadDetails({ thread, onRename, onClose }: Props & { onClose: () => void }) {
  const summary = thread.description || thread.summary;
  const details = sessionFields(thread);
  const session = eagentSessionId(thread);
  if (session) details.unshift({ key: "eagent", label: "eagent session ID", value: session, icon: IconTerminal });
  if (thread.agent) details.unshift({ key: "agent", label: "Agent", value: thread.agent, icon: IconTerminal });
  return (
    <Sheet label="Thread details" onClose={onClose} className="thread-details">
      <div className="sheet-title">
        Thread details
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close thread details"><IconClose /></button>
      </div>
      <div className="details-content">
        <h2 dir="auto">{thread.title || thread.agent || "Thread"}</h2>
        {summary && <p dir="auto"><Linkified text={summary} /></p>}
        <div className="details-actions">
          <button type="button" className="btn small" onClick={onRename}><IconEdit />Edit details</button>
          <CopyButton text={location.origin + "/t/" + encodeURIComponent(thread.id)} className="btn small" icon={<IconLink />} label="Copy thread link" showLabel />
        </div>
        <dl>
          {details.map(({ key, label, icon: Icon, value }) => (
            <div key={key} className={value.length > 19 ? "long-value" : undefined}>
              <dt><Icon aria-hidden />{label}</dt>
              <dd>
                <code>{value.split(/([/\\])/).map((part, i) => <Fragment key={i}>{part}{i % 2 === 1 && <wbr />}</Fragment>)}</code>
                <CopyButton text={value} label={"Copy " + (key === "eagent" ? label : label.toLowerCase())} className="icon-btn" />
              </dd>
            </div>
          ))}
          <div>
            <dt><IconClock aria-hidden />Started</dt>
            <dd><time dateTime={thread.created_at}>{fullDateTime(thread.created_at)}</time></dd>
          </div>
        </dl>
      </div>
    </Sheet>
  );
}

// Hold a draft only for a field the user has edited. Untouched values can
// keep changing as agent updates arrive, without sneaking into the PATCH.
function useThreadField(current: string, pinned: boolean, limit: number) {
  const [draft, setDraft] = useState<{ base: string; value: string; pin: boolean } | null>(null);
  const value = draft?.value ?? current;
  const changed = draft && (value.trim() !== draft.base.trim() || draft.pin);
  const dirty = !!changed && (value.trim() !== current.trim() || (!!value.trim() && !pinned));
  const edit = (next: string) => {
    const base = draft?.base ?? current;
    setDraft(next === base && !draft?.pin ? null : { base, value: next, pin: !!draft?.pin });
  };
  return {
    value, dirty, edit, current,
    // Match the API's rune limit. Native maxLength counts surrogate pairs twice
    // and silently drops pasted text before the user can shorten it.
    remaining: limit - Array.from(value.trim()).length,
    pinned: dirty ? !!value.trim() : pinned,
    conflict: dirty && draft?.base !== current,
    reset: () => setDraft(null),
    pin: () => setDraft({ base: current, value, pin: true }),
  };
}

function EditorField({ field, label, disabled }: {
  field: ReturnType<typeof useThreadField>;
  label: "title" | "summary";
  disabled: boolean;
}) {
  const title = label === "title";
  const id = title ? "rename" : "rename-desc";
  const status = field.dirty
    ? field.pinned ? "Pins on save" : "Clears on save"
    : field.pinned ? "Pinned by you" : "Agent updates";
  const props = {
    id, disabled, value: field.value, dir: "auto", "aria-describedby": id + "-help",
    "aria-invalid": field.remaining < 0 || undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => field.edit(e.target.value),
  };
  return (
    <div className="field">
      <div className="editor-label">
        <label htmlFor={id}>{title ? "Thread title" : "Summary"}</label>
        <span className={field.pinned ? "pinned" : ""}>{status}</span>
      </div>
      {title ? <input {...props} placeholder="Name this thread" /> :
        <textarea {...props} rows={4} placeholder="What is this thread about?" />}
      {field.conflict && (
        <div className="editor-conflict" role="status">
          <strong>Latest {label}</strong>
          <p dir="auto">{field.current || "Cleared"}</p>
        </div>
      )}
      <div className="editor-note" id={id + "-help"}>
        <span>
          {field.remaining < 0 ? (
            <strong className="editor-limit" role="alert">Remove {-field.remaining} {field.remaining === -1 ? "character" : "characters"} to save.</strong>
          ) : field.remaining <= 30 ? `${field.remaining} ${field.remaining === 1 ? "character" : "characters"} remaining` :
            field.conflict ? "Saving replaces the latest version." :
            field.dirty && !field.pinned ? "Clears this field until the agent updates it." :
            field.dirty ? "The agent will leave this " + label + " as written." :
            field.pinned ? "Clear this field to let the agent update it." :
            "Edit or pin to keep your own " + label + "."}
        </span>
        {field.dirty ? (
          <button type="button" disabled={disabled} onClick={field.reset}>{field.conflict ? "Use latest" : "Undo"}</button>
        ) : field.value.trim() && (
          <button type="button" disabled={disabled} aria-label={field.pinned ? "Clear " + label : "Pin " + label}
            onClick={field.pinned ? () => field.edit("") : field.pin}>{field.pinned ? "Clear" : "Pin"}</button>
        )}
      </div>
    </div>
  );
}

export function RenameSheet({ thread, onClose }: { thread: Thread; onClose: () => void }) {
  const title = useThreadField(thread.title, !!thread.title_pinned, 300);
  const summary = useThreadField(thread.description || thread.summary || "", !!thread.description_pinned, 2000);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const canSave = (title.dirty || summary.dirty) && title.remaining >= 0 && summary.remaining >= 0 && !saving;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const patch: { title?: string; description?: string } = {};
    if (title.dirty) patch.title = title.value.trim();
    if (summary.dirty) patch.description = summary.value.trim();
    setError("");
    setSaving(true);
    try {
      await updateThread(thread.id, patch);
      if (form.current) onClose();
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : "Couldn’t save changes. Please try again.");
    }
  };

  return (
    <Sheet onClose={() => { if (!saving) onClose(); }} label="Rename thread" className="thread-editor">
      <form ref={form} onSubmit={save} aria-busy={saving} onChange={() => setError("")}
        onKeyDown={event => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }
        }}>
        <h2>Edit thread</h2>
        <EditorField label="title" field={title} disabled={saving} />
        <EditorField label="summary" field={summary} disabled={saving} />
        {error && <p role="alert">{error}</p>}
        <div className="editor-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!canSave}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Sheet>
  );
}
