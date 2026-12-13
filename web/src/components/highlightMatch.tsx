type Context = {
  before: number;
  wide?: number;
  keepStart?: number;
};

/** In inbox rows, container width decides how much earlier context to
 * retain. Long titles can keep their opening words as well as the hit. */
export function highlightMatch(text: string, pattern: RegExp | null, context?: Context) {
  const hit = pattern?.exec(text);
  if (!hit) return text;
  const before = text.slice(0, hit.index);
  const after = text.slice(hit.index + hit[0].length);
  if (!context || before.length <= context.before) {
    return <>{before}<mark>{hit[0]}</mark>{after}</>;
  }

  // Slice code points rather than UTF-16 units. Prefer a nearby space.
  const chars = Array.from(before);
  const { wide, keepStart = 0 } = context;
  const prefix = (limit: number) => {
    const start = chars.length - limit;
    if (start <= keepStart + 3) return before;
    const space = chars.slice(start, start + Math.floor(limit / 3)).findIndex(c => /\s/u.test(c));
    const tail = chars.slice(start + space + 1).join("");
    if (!keepStart) return "…" + tail;
    const head = chars.slice(0, keepStart).join("").trimEnd();
    const cut = head.lastIndexOf(" ");
    return (cut >= head.length / 2 ? head.slice(0, cut) : head) + " … " + tail;
  };

  return <>
    {wide && wide > context.before ? <>
      <span className="match-compact">{prefix(context.before)}</span>
      <span className="match-wide">{prefix(wide)}</span>
    </> : prefix(context.before)}
    <mark>{hit[0]}</mark>{after}
  </>;
}
