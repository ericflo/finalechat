// File series such as review-07-phone-dark.png share both ends. Keep
// the first differing word visible when the label collapses in a grid.
export type FileVariant = [prefix: string, word: string, rest: string, extension: string];

export function fileVariants(names: string[]) {
  const groups = new Map<string, string[]>();
  for (const name of new Set(names)) {
    if (name.length < 18) continue;
    const key = name.slice(0, 6) + name.slice(-8);
    const group = groups.get(key);
    if (group) group.push(name);
    else groups.set(key, [name]);
  }
  const variants = new Map<string, FileVariant>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const words = group.map(name => name.split(/(?<=[ ._-])/u));
    let i = 0;
    while (words[0]?.[i] && words.every(w => w[i] === words[0]![i])) i++;
    if (!i) continue;
    words.forEach((parts, n) => {
      const prefix = parts.slice(0, i).join("");
      const word = parts[i]?.replace(/[ ._-]$/, "");
      const name = group[n]!;
      const extension = /\.[^. ]{1,5}$/u.exec(name)?.[0];
      if (!word || !extension || prefix.length + word.length >= name.length - extension.length) return;
      variants.set(name, [prefix, word, name.slice(prefix.length + word.length, -extension.length), extension]);
    });
  }
  return variants;
}
