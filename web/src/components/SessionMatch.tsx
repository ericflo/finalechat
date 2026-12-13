import type { sessionMatch } from "../lib/inbox";
import { IconBranch, IconCpu, IconFolder, IconServer } from "./Icons";
import { highlightMatch } from "./highlightMatch";

const icons = { Branch: IconBranch, Host: IconServer, Model: IconCpu, Folder: IconFolder, Project: IconFolder };

export function SessionMatch({ field, pattern }: { field: NonNullable<ReturnType<typeof sessionMatch>>; pattern: RegExp }) {
  const { label, value } = field;
  const Icon = icons[label];
  return <>
    <span className="session-field-label"><Icon aria-hidden />{label}</span>{" "}
    <bdi title={value}>{highlightMatch(value, pattern, { before: 12, wide: 42, path: true })}</bdi>
  </>;
}
