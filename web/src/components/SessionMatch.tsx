import type { sessionMatch, SessionHint } from "../lib/inbox";
import { IconBranch, IconCpu, IconFolder, IconServer, IconTerminal } from "./Icons";
import { highlightMatch } from "./highlightMatch";

const icons = { Branch: IconBranch, Host: IconServer, Model: IconCpu, Folder: IconFolder, Project: IconFolder, Session: IconTerminal };

export function SessionMatch({ field, pattern }: { field: NonNullable<ReturnType<typeof sessionMatch>>; pattern: RegExp }) {
  const { label, value } = field;
  const Icon = icons[label];
  return <>
    <span className="session-field-label"><Icon aria-hidden />{label}</span>{" "}
    <bdi title={value}>{highlightMatch(value, pattern, { before: 12, wide: 42, path: true })}</bdi>
  </>;
}

export function SessionLabel({ hint, distinct }: { hint: SessionHint; distinct?: boolean }) {
  const Icon = icons[hint.label];
  return (
    <span className="session-hint" data-distinct={distinct || undefined} title={`${hint.label} · ${hint.title}`}>
      <Icon role="img" aria-label={hint.label} /><bdi>{hint.value}</bdi>
    </span>
  );
}
