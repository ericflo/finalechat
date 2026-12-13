import type { FileVariant } from "../lib/fileVariants";
import { highlightMatch } from "./highlightMatch";
import "./file-name.css";

// A compact row keeps the extension and the end of the last word, unless
// a search match needs the space. Expanded lists wrap the complete name.
export function FileName({ name, match, compact, variant, className = "" }: {
  name: string; match: RegExp | null; compact: boolean; variant?: FileVariant; className?: string;
}) {
  if (!compact || match?.test(name)) {
    return <bdi className={className}>{highlightMatch(name, match, compact ? { before: 4 } : undefined)}</bdi>;
  }
  if (variant) {
    return <bdi className={className + " file-variant"}>
      <span>{variant[0]}</span><span>{variant[1]}</span><span>{variant[2]}</span><span>{variant[3]}</span>
    </bdi>;
  }
  const suffix = /(?:^|[ ._-])([^ ._-]{1,8}\.[^ ._-]{1,5})$/u.exec(name)?.[1]
    ?? /[^ ._-]{1,6}\.[^ ._-]{1,5}$/u.exec(name)?.[0];
  if (!suffix || suffix === name) return <bdi className={className}>{name}</bdi>;
  return <bdi className={className + " file-split"}><span>{name.slice(0, -suffix.length)}</span><span>{suffix}</span></bdi>;
}
