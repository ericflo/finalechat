import { useRef, useState, type KeyboardEvent } from "react";
import { useSearchPattern } from "../lib/useSearchPattern";
import { IconClose, IconSearch } from "./Icons";

// Question history and the pending picker share a search field and keyboard
// behavior. Enter reaches the first result without opening an answer form.
export function useQuestionSearch(label: string, placeholder = label) {
  const [query, setQuery] = useState("");
  const match = useSearchPattern(query.trim());
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const down = event.key === "ArrowDown";
    const next = down ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling;
    if (next instanceof HTMLButtonElement) next.focus();
    else if (!down) search.current?.focus();
  };
  const field = (
    <div className="search">
      <IconSearch aria-hidden />
      <input type="search" placeholder={placeholder} aria-label={label}
        ref={search} value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            clear();
          } else if (event.key === "ArrowDown" || event.key === "Enter") {
            event.preventDefault();
            list.current?.querySelector<HTMLButtonElement>(":scope > button")?.focus();
          }
        }} />
      {query && <button type="button" aria-label="Clear question search" onClick={clear}><IconClose aria-hidden /></button>}
    </div>
  );
  return { match, list, field, clear, moveFocus };
}
