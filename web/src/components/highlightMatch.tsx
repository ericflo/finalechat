type Context = {
  before: number;
  narrow?: number;
  wide?: number;
  keepStart?: number;
  path?: boolean;
};

/** In inbox rows, container width decides how much earlier context to
 * retain. Long titles can keep their opening words as well as the hit. */
export function highlightMatch(text: string, pattern: RegExp | null, context?: Context) {
  const hit = pattern?.exec(text);
  if (!hit) return text;
  const before = text.slice(0, hit.index);
  const after = text.slice(hit.index + hit[0].length);
  if (!context || before.length <= (context.narrow ?? context.before)) {
    return <>{before}<mark>{hit[0]}</mark>{after}</>;
  }

  // Slice code points rather than UTF-16 units. Prefer a nearby space.
  const chars = Array.from(before);
  const { narrow, wide, keepStart = 0 } = context;
  const prefix = (limit: number) => {
    const start = chars.length - limit;
    if (start <= keepStart + 3) return before;
    if (context.path) {
      // Keep whole folders when possible, including the separator so
      // a shortened absolute path still reads as a path.
      const separator = chars.slice(start, -1).findIndex(c => c === "/" || c === "\\");
      if (separator >= 0) return "…" + chars.slice(start + separator).join("");
    }
    const space = /\s/u.test(chars[start - 1]!) ? -1 :
      chars.slice(start, start + Math.floor(limit / 3)).findIndex(c => /\s/u.test(c));
    const tail = chars.slice(start + space + 1).join("");
    if (!keepStart) return "…" + tail;
    const head = chars.slice(0, keepStart).join("").trimEnd();
    const cut = head.lastIndexOf(" ");
    return (cut >= head.length / 2 ? head.slice(0, cut) : head) + " … " + tail;
  };

  return <>
    {narrow && <span className="match-narrow">{prefix(narrow)}</span>}
    {wide || narrow ? <>
      <span className="match-compact">{prefix(context.before)}</span>
      {wide && <span className="match-wide">{prefix(wide)}</span>}
    </> : prefix(context.before)}
    <mark>{hit[0]}</mark>{after}
  </>;
}
