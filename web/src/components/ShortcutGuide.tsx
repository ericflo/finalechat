import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Route } from "../lib/router";
import { Sheet } from "./Common";
import { IconBack, IconBookmark, IconCheck, IconChevron, IconClose, IconCompare, IconInbox, IconKeyboard, IconMaximize, IconPhone, IconReply, IconSearch, IconSelect, IconSend } from "./Icons";
import { SwipeReply } from "./SwipeReply";
import "./shortcuts.css";

type Mode = "keyboard" | "touch";
const OpenGuide = createContext<() => void>(() => {});

export function ShortcutGuide({ route, children }: { route: Route; children: ReactNode }) {
  const [mode, setMode] = useState<Mode | null>(null);
  useEffect(() => setMode(null), [route]);
  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=textbox]"))) return;
      if (document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      setMode("keyboard");
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);
  const close = () => setMode(null);
  return (
    <OpenGuide.Provider value={() => setMode(matchMedia("(any-pointer: coarse)").matches ? "touch" : "keyboard")}>
      {children}
      {mode && (
        <Sheet label="Shortcuts and gestures" className="shortcut-guide" onClose={close}>
          <header>
            <h2>Shortcuts &amp; gestures</h2>
            <button type="button" className="icon-btn" aria-label="Close guide" onClick={close}><IconClose /></button>
          </header>
          <div className="guide-toggle segmented" role="group" aria-label="Input method">
            <button type="button" aria-pressed={mode === "keyboard"} className={mode === "keyboard" ? "active" : ""} onClick={() => setMode("keyboard")}>
              <IconKeyboard aria-hidden />Keyboard
            </button>
            <button type="button" aria-pressed={mode === "touch"} className={mode === "touch" ? "active" : ""} onClick={() => setMode("touch")}>
              <IconPhone aria-hidden />Touch
            </button>
          </div>
          <div className="guide-body" key={mode} tabIndex={0}>
            {mode === "keyboard" ? <Keyboard /> : <Gestures />}
          </div>
        </Sheet>
      )}
    </OpenGuide.Provider>
  );
}

export function ShortcutButton({ compact = false }: { compact?: boolean }) {
  const open = useContext(OpenGuide);
  return (
    <button type="button" className={compact ? "icon-btn" : "setting link"} title="Shortcuts and gestures (?)"
      aria-haspopup="dialog" aria-label="Shortcuts and gestures" aria-keyshortcuts="Shift+/" onClick={open}>
      {compact ? <IconKeyboard aria-hidden /> : <>
        <span className="label"><IconKeyboard aria-hidden />Shortcuts and gestures</span><IconChevron className="chev" />
      </>}
    </button>
  );
}

function Keyboard() {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  const groups = [
    { title: "Navigation", Icon: IconInbox, rows: [
      ["Open this guide", "?"],
      ["Focus search", mod, "K"],
      ["Move through results", "↑", "↓"],
      ["Open inbox or sidebar actions", "→"],
      ["Move between actions", "←", "→"],
      ["Return to the search field", "Esc"],
      ["Search messages from inbox search", "Enter"],
      ["Search messages from the thread list", "Shift", "Enter"],
      ["Switch threads outside a text field", "Alt", "↓"],
      ["Resume previous thread", "Alt", "↓", "Enter"],
      ["Preview an inbox or sidebar thread", "Hold Space"],
      ["Pin a sidebar preview", "Shift", "Space"],
      ["Browse threads in preview", "↑", "↓"],
      ["Browse images in preview", "←", "→"],
      ["Read a saved message or search result", "Space"],
      ["Resize the focused divider", "←", "→"],
      ["Reset the focused divider", "Enter"],
      ["Close a dialog", "Esc"],
    ] },
    { title: "In a conversation", Icon: IconReply, rows: [
      ["Focus visible message actions outside a text field", "Alt", "↑"],
      ["Jump to the reply from a timeline marker", "Shift", "Enter"],
      ["Previous or next message", "↑", "↓"],
      ["Move between message actions", "←", "→"],
      ["First or last loaded message", "Home / End"],
      ["Send a reply", mod, "Enter"],
      ["Start a new line", "Shift", "Enter"],
      ["Send a new session prompt", mod, "Enter"],
      ["Expand your draft", mod, "Shift", "Enter"],
      ["Bold in the expanded editor", mod, "B"],
      ["Italic in the expanded editor", mod, "I"],
    ] },
    { title: "Thread search", Icon: IconSearch, rows: [
      ["Older match", "Enter"],
      ["Newer match", "Shift", "Enter"],
      ["Search the full thread", mod, "Enter"],
      ["Close search", "Esc"],
    ] },
    { title: "Files and images", Icon: IconMaximize, rows: [
      ["Move between tiles", "Arrows"],
      ["Preview a focused image", "Hold Space"],
      ["Browse while holding Space", "←", "→"],
    ] },
    { title: "Image viewer", Icon: IconMaximize, rows: [
      ["Previous or next image", "←", "→"],
      ["Zoom in or out", "+", "−"],
      ["Pan while zoomed", "Shift", "Arrows"],
      ["Fit image", "0"],
      ["Preview one side in Compare", "Hold A or B"],
      ["Compare tops or bottoms", "Shift", "Home / End"],
    ] },
  ];
  return <div className="key-groups">
    {groups.map(({ title, rows, Icon }) => (
      <section key={title}>
        <h3><Icon aria-hidden />{title}</h3>
        <dl>{rows.map(([label, ...keys]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{keys.map(key => <kbd key={key}>{key}</kbd>)}</dd>
          </div>
        ))}</dl>
      </section>
    ))}
  </div>;
}

const tips = [
  { Icon: IconBack, title: "Return to the list", detail: "Swipe right anywhere in a conversation, including on messages. Pull back before lifting to stay in the conversation." },
  { Icon: IconInbox, title: "Switch threads", detail: "Pull down from Back and release on a thread. The previous thread comes first. Hold Back for the full list." },
  { Icon: IconSearch, title: "Skim a conversation", detail: "Hold Find and slide down to preview your messages and the replies. Amber dots mark important exchanges. Lift to jump." },
  { Icon: IconInbox, title: "Preview without marking read", detail: "Hold the three dots in the inbox or a thread title in the sidebar. Slide sideways to see images. Lift to close." },
  { Icon: IconCheck, title: "Act on a thread", detail: "Swipe left on an inbox row, then tap to mark it read or unread, star it, or archive it." },
  { Icon: IconChevron, title: "Close a sheet", detail: "Pull down on the handle at the top. Slide back up to keep it open." },
  { Icon: IconSelect, title: "Select several threads", detail: "Hold an inbox row, then tap more rows." },
  { Icon: IconReply, title: "Quote just a passage", detail: "Select text, tap the three dots beside the time, then choose Reply." },
  { Icon: IconBookmark, title: "Save a message", detail: "Tap the time and choose Save message. A bookmark appears beside the time." },
  { Icon: IconSend, title: "Choose when to send", detail: "In a live agent chat, hold Send for delivery options." },
  { Icon: IconMaximize, title: "Skim screenshots", detail: "Hold an image in a message or in Files, then slide sideways. Lift to return." },
  { Icon: IconCompare, title: "Compare screenshots", detail: "Tap Compare on a report or choose two images in Files. Drag either zoomed image to move both. Hold A or B to see one alone." },
  { Icon: IconMaximize, title: "Inspect a screenshot", detail: "Double-tap to zoom. Choose Read to scroll through tall images. Swipe down to close when zoomed out." },
];

function Gestures() {
  const list = useRef<HTMLDivElement>(null);
  const [quoted, setQuoted] = useState(false);
  const sample = "Your preview is ready.";
  return <>
    <section className="practice" ref={list}>
      <div className="practice-copy">
        <h3>Swipe left to reply</h3>
        <p>Start on message text or a folded report. Try it here without sending.</p>
      </div>
      <div className="msg agent">
        <div className="bubble"><div className="body">{sample}</div></div>
        <svg className="swipe-hint" aria-hidden viewBox="0 0 74 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round">
          <path d="M65 12H5" strokeDasharray="1 5" />
          <path d="M12 5l-7 7 7 7" />
          <circle cx="65" cy="12" r="6" fill="currentColor" />
        </svg>
        <button type="button" className="practice-button" data-reply onClick={() => setQuoted(true)}>
          <IconReply aria-hidden />Reply
        </button>
      </div>
      <SwipeReply list={list} />
      <div className="practice-result" role="status">
        {quoted && <>
          <IconCheck aria-hidden /><span>Quote added</span>
          <button type="button" onClick={() => setQuoted(false)}>Try again</button>
        </>}
      </div>
    </section>
    <ul className="gesture-tips">
      {tips.map(({ Icon, title, detail }) => (
        <li key={title}>
          <Icon aria-hidden />
          <div><h3>{title}</h3><p>{detail}</p></div>
        </li>
      ))}
    </ul>
  </>;
}
