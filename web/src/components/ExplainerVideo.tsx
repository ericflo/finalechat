import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import posterJpg from "../assets/explainer-poster.jpg";
import posterWebp from "../assets/explainer-poster.webp";

/** Where the explainer film is hosted. The frame below plays its video file
 *  when pressed, so the server's Content-Security-Policy has to allow media
 *  from this origin: it must equal explainerOrigin in
 *  internal/api/middleware.go, and a Go test compares the two. */
export const EXPLAINER_ORIGIN = "https://finalechat-explainer.neuralcolumn.com";

const PAGE = `${EXPLAINER_ORIGIN}/`;
const VIDEO = `${EXPLAINER_ORIGIN}/finalechat-small.mp4`;

/** The explainer film on the homepage: a poster from the bundle until it is
 *  pressed, so nothing is fetched from the film's host on page load. A
 *  modifier-click opens the film's own page, and so does the link offered
 *  when the video cannot be loaded. */
export function ExplainerVideo() {
  const [stage, setStage] = useState<"poster" | "video" | "error">("poster");
  const [poster, setPoster] = useState("");
  const [attempt, setAttempt] = useState(0);
  const imgRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);

  // Mount the player and start it inside the press itself: browsers only
  // let a video with sound start from a user gesture.
  const start = () => {
    const img = imgRef.current;
    flushSync(() => {
      if (img) setPoster(img.currentSrc || img.src || "");
      setAttempt((n) => n + 1);
      setStage("video");
    });
    const v = videoRef.current;
    if (!v) return;
    v.focus();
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
          <p className="home-sub">What you can do with it from your phone, and how it works.</p>
        </div>
        <a className="explainer-more" href={PAGE} target="_blank" rel="noopener">
          Full page and downloads →
        </a>
      </div>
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
            key={attempt}
            ref={videoRef}
            src={VIDEO}
            poster={poster || undefined}
            controls
            playsInline
            autoPlay
            preload="auto"
            aria-label="Finalechat explainer video"
            onError={(e) => {
              // An error after it has started is the player's to show.
              if (e.currentTarget.currentTime > 0) return;
              setStage("error");
            }}
          />
        )}
        {stage === "error" && (
          <div className="video-err">
            <p>The video could not be loaded here.</p>
            <div className="video-err-actions">
              <button type="button" className="btn primary" ref={retryRef} onClick={start}>
                Try again
              </button>
              <a className="btn" href={PAGE} target="_blank" rel="noopener">
                Open explainer page →
              </a>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
