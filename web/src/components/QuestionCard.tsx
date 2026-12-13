import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { answerQuestion, dismissQuestion, getState, setQuestionDraft, toast, useStore, type QuestionDraft } from "../lib/store";
import { questionExpiry, questionLabels, questionStatus } from "../lib/questions";
import type { Question } from "../lib/types";
import { navigate } from "../lib/router";
import { threadTitle } from "../lib/inbox";
import { compactTime, countdown, fullDateTime, serverNow, useNow } from "../lib/time";
import { useGrowingTextarea } from "../lib/useGrowingTextarea";
import { IconCheck } from "./Icons";
import { Link, Linkified } from "./Common";
import { AnsweredQuestion } from "./AnsweredQuestion";
import { AnswerReview } from "./AnswerReview";

/** Options shown before an expander; a phone question is a 2-5 way choice. */
const maxOptions = 5;

export const QuestionCard = memo(function QuestionCard({ q, showThread, showAgent, highlight, searchHit, preview }: { q: Question; preview?: boolean; searchHit?: boolean; showThread?: boolean; showAgent?: boolean; highlight?: boolean }) {
  const thread = useStore((s) => s.threads[q.thread_id]);
  const draft = useStore((s) => s.questionDrafts[q.id]);
  const { selected = [], text = "", action } = draft ?? {};
  const busy = !!action;
  const input = useRef<HTMLTextAreaElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const edit = (change: Partial<Pick<QuestionDraft, "selected" | "text">>) => setQuestionDraft(q.id, { threadId: q.thread_id, selected, text, ...change });
  const [reviewing, setReviewing] = useState(false);
  const [confirmDismiss, setConfirmDismiss] = useState(false);
  // Never hide a restored choice behind the expander.
  const [allOptions, setAllOptions] = useState(() => q.options.slice(maxOptions).some((o) => selected.includes(o.label)));
  const ref = useRef<HTMLDivElement>(null);
  // In the inbox the card sits above the thread list, so it stays small: a
  // long prompt is cut to a few lines until asked for, and the send button
  // appears once there is an answer to send.
  const compact = !!showThread;
  const promptId = preview ? undefined : `q-prompt-${q.id}`;
  const promptRef = useRef<HTMLDivElement>(null);
  const [wholePrompt, setWholePrompt] = useState(false);
  const [promptCut, setPromptCut] = useState(false);
  useLayoutEffect(() => {
    const el = promptRef.current;
    if (!el || !compact || wholePrompt) return;
    const measure = () => setPromptCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [compact, wholePrompt, q.prompt]);
  const dismissRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  // Focus follows the confirmation in and back out, so a keyboard or screen
  // reader user is never dropped on <body>.
  useEffect(() => {
    if (confirmDismiss) keepRef.current?.focus();
    else if (wasConfirming.current && document.activeElement === document.body) dismissRef.current?.focus({ preventScroll: true });
    wasConfirming.current = confirmDismiss;
  }, [confirmDismiss]);
  const expiresAt = questionExpiry(q);
  // Tick every second in the last ten minutes, every half minute otherwise.
  const now = useNow(q.status === "pending" && expiresAt - serverNow() < 10 * 60 * 1000 ? 1000 : 30000);
  const remaining = expiresAt - now;
  const status = questionStatus(q, now);
  const pending = status === "pending";

  useEffect(() => {
    if (!highlight || !ref.current) return;
    const el = ref.current;
    // Start below the measured header. Centering a tall card can hide
    // the prompt above it and the answer behind the sticky composer.
    const reveal = () => el.scrollIntoView({ block: "start", behavior: "instant" });
    reveal();
    // Images or a summary arriving above the question can move it after
    // the first paint. Only follow layout changes until the reader acts.
    const observer = new ResizeObserver(reveal);
    const transcript = el.closest(".messages");
    const header = el.closest(".thread-page")?.querySelector(".topbar");
    if (transcript) observer.observe(transcript);
    if (header) observer.observe(header);
    const gestures = ["pointerdown", "wheel", "keydown", "touchstart"];
    const stop = () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      gestures.forEach(event => window.removeEventListener(event, stop, true));
    };
    const timeout = window.setTimeout(stop, 1500);
    gestures.forEach(event => window.addEventListener(event, stop, { capture: true, passive: true }));
    return stop;
  }, [highlight]);

  useEffect(() => {
    if (!confirmDismiss) return;
    const t = window.setTimeout(() => setConfirmDismiss(false), 6000);
    return () => window.clearTimeout(t);
  }, [confirmDismiss]);

  useGrowingTextarea(input, text);

  useEffect(() => {
    if (!preview && !pending && draft) setQuestionDraft(q.id, null);
  }, [pending, draft, q.id, preview]);

  const toggle = (label: string) => {
    if (!pending || busy) return;
    const next = selected.includes(label) ? selected.filter((l) => l !== label) : q.multi_select ? [...selected, label] : [label];
    edit({ selected: next });
  };

  useLayoutEffect(() => { if (searchHit) setAllOptions(true); }, [searchHit]);
  const expanded = allOptions || q.options.length <= maxOptions;
  const pair = q.options.length === 2 && q.options.every((o) => !o.description && o.label.length <= 12);
  const short = q.options.every((o) => !o.description && o.label.length <= 28);
  const visible = expanded ? q.options : q.options.slice(0, maxOptions);
  const focusOption = (i: number) => {
    const choice = options.current?.querySelectorAll<HTMLButtonElement>(".q-option")[i];
    if (!choice) return;
    // Native focus can consider a choice behind the sticky composer visible.
    // Explicit scrolling respects the measured header and composer margins.
    choice.focus({ preventScroll: true });
    choice.scrollIntoView({ block: "nearest", behavior: "instant" });
  };
  const moveChoice = (e: React.KeyboardEvent, index: number) => {
    if (q.multi_select || busy || e.altKey || e.metaKey || e.ctrlKey) return;
    const n = visible.length;
    let next: number;
    switch (e.key) {
      case "ArrowUp": case "ArrowLeft": next = (index + n - 1) % n; break;
      case "ArrowDown": case "ArrowRight": next = (index + 1) % n; break;
      case "Home": next = 0; break;
      case "End": next = n - 1; break;
      default: return;
    }
    e.preventDefault();
    edit({ selected: [visible[next]!.label] });
    focusOption(next);
  };

  const label = !q.multi_select && !text.trim() ? selected[0] : undefined;
  const sendLabel = label && label.length <= 32 ? `Send · ${label}` : "Send answer";
  const canSubmit = pending && !busy && !confirmDismiss && (selected.length > 0 || text.trim().length > 0);
  const resolve = async (kind: "answer" | "dismiss") => {
    if (!pending || busy || (kind === "answer" && !canSubmit)) return;
    setConfirmDismiss(false);
    // A navigation during delivery must not offer another Send or Dismiss.
    const attempt = { threadId: q.thread_id, selected, text, action: kind };
    setQuestionDraft(q.id, attempt);
    try {
      if (kind === "answer") {
        const sent = await answerQuestion(q.id, { selected, text: text.trim() || undefined });
        if (!sent) return;
        // In the conversation the resolved card stays on screen. In the
        // inbox it disappears, so leave a way back to this exact answer.
        if (location.pathname === "/" || location.pathname === "/board") {
          const source = location.pathname === "/board" ? "&from=board" : "";
          toast("Answer sent", "success", {
            label: "View answer",
            onClick: () => navigate(`/t/${sent.id}?q=${q.id}${source}`),
          }, threadTitle(sent));
        }
        if (navigator.vibrate) navigator.vibrate(12);
      } else {
        if (await dismissQuestion(q.id)) toast("Dismissed. Nothing was sent to the agent.");
      }
    } catch (err) {
      if (getState().questionDrafts[q.id] !== attempt) return;
      setQuestionDraft(q.id, draft ?? null);
      toast(err instanceof Error ? err.message : kind === "answer" ? "Could not send the answer." : "Could not dismiss.", "error");
    }
  };

  const statusLabel = questionLabels[status];
  const header = typeof q.meta.header === "string" && q.meta.header.trim() ? q.meta.header.trim().slice(0, 48) : "";
  const urgent = pending && remaining < 2 * 60 * 1000;
  const expiry = pending && q.expires_at && (
    <span className={`q-expires ${urgent ? "urgent" : ""}`} title={fullDateTime(q.expires_at)}>
      Expires in {countdown(remaining)}
    </span>
  );

  return (
    <div ref={ref} onKeyDown={(e) => {
      if (e.key === "Escape" && confirmDismiss) {
        e.preventDefault();
        setConfirmDismiss(false);
      }
    }} className={`question ${compact && pair && !q.multi_select && !header ? "quick-choice" : ""} ${pending ? "" : "resolved"} ${highlight ? "highlight" : ""}`} data-question-id={preview ? undefined : q.id} data-scroll-anchor={showThread && !preview ? `/t/${q.thread_id}?q=${q.id}` : undefined}>
      <div className="q-subject">
        <div className="q-head">
          {showThread && thread && (
            <Link href={`/t/${thread.id}?q=${q.id}`} className="q-agent" aria-label={`Open thread ${thread.title || thread.agent}`}>
              <span className="q-agent-name">
                <bdi>{thread.title || thread.agent || "Thread"}</bdi>
                {showAgent && thread.title && thread.agent && <span className="q-agent-sub"> · {thread.agent}</span>}
              </span>
            </Link>
          )}
          {(!showThread || !pending || header) && <span className={`q-eyebrow ${pending ? "" : "muted"}`}>{pending && header ? header : statusLabel}</span>}
          {compact && expiry ? expiry : (
            <span className="q-time" title={fullDateTime(q.created_at)}>
              {compactTime(q.created_at, now)}
            </span>
          )}
        </div>
        {/* In the inbox the prompt is a preview: paragraphs run on consecutive
            lines, so the cut never lands on an empty one. */}
        <div dir="auto" ref={promptRef} id={promptId} className={`q-prompt ${compact && !wholePrompt ? "cut" : ""}`}><Linkified text={compact && !wholePrompt ? q.prompt.replace(/\n\s*\n+/g, "\n") : q.prompt} /></div>
        {compact && promptCut && !wholePrompt && (
          <button type="button" className="q-more" onClick={() => setWholePrompt(true)}>
            Show all
          </button>
        )}
      </div>

      {pending && (
        <>
          {q.options.length > 0 && q.multi_select && (
            <div className="q-selection">
              <span aria-live="polite">{selected.length ? `${selected.length} of ${q.options.length} selected` : "Select all that apply"}</span>
              {selected.length > 0 && <button type="button" disabled={busy} onClick={() => { edit({ selected: [] }); focusOption(0); }}>Clear choices</button>}
            </div>
          )}
          {q.options.length > 0 && (
            <div
              ref={options}
              className={`q-options${pair ? " pair" : short ? " short" : ""}`}
              role={q.multi_select ? "group" : "radiogroup"}
              aria-labelledby={promptId}
            >
              {visible.map((o, i) => {
                const on = selected.includes(o.label);
                return (
                  <button
                    key={o.label}
                    type="button"
                    className={`q-option ${on ? "selected" : ""}`}
                    role={q.multi_select ? "checkbox" : "radio"}
                    aria-checked={on}
                    tabIndex={q.multi_select || on || (!selected.length && i === 0) ? 0 : -1}
                    onKeyDown={(e) => moveChoice(e, i)}
                    disabled={busy}
                    onClick={() => toggle(o.label)}
                  >
                    <span className={`radio ${q.multi_select ? "square" : ""}`}>{on && <IconCheck />}</span>
                    <span>
                      <div dir="auto" className="o-label">{o.label}</div>
                      {o.description && <div dir="auto" className="o-desc">{o.description}</div>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {!expanded && (
            <button type="button" className="btn small q-expand" onClick={() => {
              setAllOptions(true);
              requestAnimationFrame(() => focusOption(maxOptions));
            }}>
              +{q.options.length - maxOptions} more option{q.options.length - maxOptions === 1 ? "" : "s"}
            </button>
          )}
          {q.allow_freeform && (
            <div className="q-free">
              <textarea
                dir="auto"
                ref={input}
                placeholder={selected.length ? "Add a note (optional)…" : q.options.length ? compact ? "Other answer…" : "Or write your own answer…" : "Write your answer…"}
                aria-label={selected.length ? "Add a note" : "Your answer"}
                aria-describedby={promptId}
                disabled={busy}
                value={text}
                rows={1}
                onChange={(e) => edit({ text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void resolve("answer");
                  }
                }}
              />
            </div>
          )}
          <div className="q-actions">
            {(!compact || canSubmit || action === "answer") && (
              <div className="q-submit">
                <button type="button" className="btn primary q-send" disabled={!canSubmit} onClick={() => void resolve("answer")}>
                  {action === "answer" ? "Sending…" : sendLabel}
                </button>
                {q.multi_select && selected.length > 0 && (
                  <button type="button" className="btn q-review" aria-haspopup="dialog" disabled={busy || confirmDismiss}
                    aria-label={`Review ${selected.length} selected ${selected.length === 1 ? "choice" : "choices"}`}
                    onClick={() => setReviewing(true)}>
                    Review <span>{selected.length}</span>
                  </button>
                )}
              </div>
            )}
            {reviewing && !busy && (
              <AnswerReview prompt={q.prompt} note={text.trim()} selected={selected} canSubmit={canSubmit}
                onChange={selected => edit({ selected })}
                onClose={() => {
                  setReviewing(false);
                  if (!selected.length) requestAnimationFrame(() => focusOption(0));
                }}
                onSend={() => { setReviewing(false); void resolve("answer"); }} />
            )}
            <div className="q-foot">
              {!compact && expiry}
              <span className="spacer" />
              <button
                ref={dismissRef}
                type="button"
                className="btn ghost small"
                disabled={busy || confirmDismiss}
                aria-expanded={confirmDismiss}
                aria-controls={`q-confirm-${q.id}`}
                onClick={() => setConfirmDismiss(true)}
              >
                {action === "dismiss" ? "Dismissing…" : "Dismiss"}
              </button>
            </div>
            {confirmDismiss && (
              <div className="q-confirm" id={`q-confirm-${q.id}`} role="group" aria-labelledby={`q-confirm-text-${q.id}`}>
                <span id={`q-confirm-text-${q.id}`}>Dismiss this question? Nothing is sent to the agent.</span>
                <div className="q-confirm-actions">
                  <button ref={keepRef} type="button" className="btn small" onClick={() => setConfirmDismiss(false)}>
                    Keep
                  </button>
                  <button type="button" className="btn small danger" disabled={busy} onClick={() => void resolve("dismiss")}>
                    {action === "dismiss" ? "Dismissing…" : "Dismiss"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {q.status === "answered" && q.answer && <AnsweredQuestion question={q} answer={q.answer} />}
      {(status === "cancelled" || status === "expired" || status === "dismissed") && (
        <div className="q-answer gone">
          {status === "cancelled" ? "The agent withdrew this question." : status === "expired" ? "This question expired before it was answered." : "You dismissed this question. Nothing was sent."}
        </div>
      )}
    </div>
  );
});
