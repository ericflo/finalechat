import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { IconChevron, IconList } from "./Icons";
import posterJpg from "../assets/explainer-poster.jpg";
import posterWebp from "../assets/explainer-poster.webp";

/** Where the explainer film is hosted. The frame below plays its video file
 *  when pressed, so the server's Content-Security-Policy has to allow media
 *  from this origin: it must equal explainerOrigin in
 *  internal/api/middleware.go, and a Go test compares the two. */
export const EXPLAINER_ORIGIN = "https://finalechat-explainer.neuralcolumn.com";

const PAGE = `${EXPLAINER_ORIGIN}/`;
const VIDEO = `${EXPLAINER_ORIGIN}/finalechat-small.mp4`;

// Chapter boundaries in the 15:08 cut, in seconds. Keep the precise
// start for seeking even though the player displays whole seconds.
const chapters = [
  { at: 0, title: "Agents on your phone" },
  { at: 147.76, title: "Send, ask, and wait" },
  { at: 280.69, title: "Inbox and notifications" },
  { at: 413.1, title: "Live status updates" },
  { at: 497.41, title: "Hooks and remote mode" },
  { at: 589.96, title: "Start a session remotely" },
  { at: 716.38, title: "Settings and artifacts" },
  { at: 831.9, title: "Self-hosting and setup" },
];

function chapterAt(seconds: number) {
  const next = chapters.findIndex(item => item.at > seconds);
  return (next < 0 ? chapters.length : next) - 1;
}

function timestamp(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

/** The explainer film on the homepage: a poster from the bundle until it is
 *  pressed, so nothing is fetched from the film's host on page load. A
 *  modifier-click opens the film's own page, and so does the link offered
 *  when the video cannot be loaded. */
export function ExplainerVideo() {
  const [stage, setStage] = useState<"poster" | "video" | "error">("poster");
  const [poster, setPoster] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const pending = useRef<number | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);

  // Mount the player and start it inside the press itself: browsers only
  // let a video with sound start from a user gesture.
  const start = (at = 0) => {
    const img = imgRef.current;
    flushSync(() => {
      if (img) setPoster(img.currentSrc || img.src || "");
      setStage("video");
      setChapter(chapterAt(at));
    });
    const v = videoRef.current;
    if (!v) return;
    // A chapter may be the first interaction, before the browser knows
    // the media duration. Only the latest selection should take effect.
    pending.current = v.readyState === 0 ? at : null;
    if (pending.current === null) v.currentTime = at;
    v.focus({ preventScroll: true });
    v.scrollIntoView({ block: "nearest" });
    void v.play().catch(() => {
      // The controls are there; a refused autoplay leaves a paused player.
    });
  };

  useEffect(() => {
    if (stage === "error") retryRef.current?.focus();
  }, [stage]);

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    start();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLAnchorElement>) => {
    if (e.key !== " ") return;
    e.preventDefault();
    start();
  };

  return (
    <section className="home-wrap home-section explainer" id="explainer" tabIndex={-1} aria-labelledby="explainer-title">
      <div className="explainer-head">
        <div>
          <h2 id="explainer-title">Watch the explainer</h2>
          <p className="home-sub">See how a question goes from your terminal to your phone and back.</p>
        </div>
        <a className="explainer-more" href={PAGE} target="_blank" rel="noopener">
          Full page and downloads →
        </a>
      </div>
      <div className="explainer-player">
        <div className="video-frame">
          {stage === "poster" && (
            <a className="video-facade" href={PAGE} target="_blank" rel="noopener" role="button" aria-label="Play the Finalechat explainer video (15 minutes, with captions)" onClick={onClick} onKeyDown={onKeyDown}>
              <picture>
                <source srcSet={posterWebp} type="image/webp" />
                <img ref={imgRef} src={posterJpg} alt="Finalechat explainer video thumbnail: an agent's question in a terminal, and the same question on a phone, joined through Finalechat" width={1600} height={900} loading="lazy" decoding="async" />
              </picture>
              <span className="video-scrim" aria-hidden="true" />
              <span className="video-play" aria-hidden="true">
                <svg viewBox="0 0 24 24" focusable="false">
                  <polygon points="8,5 20,12 8,19" />
                </svg>
              </span>
              <span className="video-meta" aria-hidden="true">
                15:08 · captions
              </span>
            </a>
          )}
          {stage === "video" && (
            <video
              ref={videoRef}
              src={VIDEO}
              poster={poster || undefined}
              controls
              playsInline
              autoPlay
              preload="auto"
              aria-label="Finalechat explainer video"
              onLoadedMetadata={e => {
                if (pending.current) e.currentTarget.currentTime = pending.current;
                pending.current = null;
              }}
              onTimeUpdate={e => {
                if (pending.current !== null) return;
                setChapter(chapterAt(e.currentTarget.currentTime));
              }}
              onError={e => {
                setRetryAt(pending.current ?? e.currentTarget.currentTime);
                setStage("error");
              }}
            />
          )}
          {stage === "error" && (
            <div className="video-err">
              <p>The video could not be loaded here.</p>
              <div className="video-err-actions">
                <button type="button" className="btn primary" ref={retryRef} onClick={() => start(retryAt)}>
                  {retryAt > 0 ? "Retry at " + timestamp(retryAt) : "Try again"}
                </button>
                <a className="btn" href={PAGE} target="_blank" rel="noopener">
                  Open explainer page →
                </a>
              </div>
            </div>
          )}
        </div>
        <div className="film-index">
          <h3><IconList aria-hidden /> Chapters</h3>
          <button type="button" className="film-toggle" aria-expanded={expanded}
            aria-controls="film-chapters" onClick={() => setExpanded(open => !open)}>
            <IconList aria-hidden /> Chapters
            <span>{stage === "video" ? chapters[chapter]?.title : chapters.length}</span>
            <IconChevron aria-hidden />
          </button>
          <ol id="film-chapters" className="film-chapters" aria-label="Video chapters">
            {chapters.map(({ at, title }, index) => (
              <li key={at}>
                <button type="button" aria-current={stage === "video" && index === chapter ? "true" : undefined}
                  onClick={() => start(at)}>
                  <span>{timestamp(at)}</span>
                  {title}
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
