import { useState } from "react";
import { IconCheck, IconChevron, IconClock, IconFile, IconInbox, IconQuestion, IconTerminal } from "./Icons";
import "./sample-inbox.css";

const sessions = [
  { title: "Trail journal", agent: "Claude Code", status: "Needs you", icon: IconQuestion, color: "amber" },
  { title: "Search speed", agent: "Codex", status: "Running", icon: IconTerminal, color: "purple" },
  { title: "Release notes", agent: "Antigravity", status: "Done", icon: IconFile, color: "green" },
] as const;

const questions = [
  ["When will I get a notification?", "With notifications on, questions and important updates reach your phone. Routine messages arrive quietly unless you choose to get them all."],
  ["Can I send files back?", "Yes. Send screenshots, photos and files in the same thread. With remote mode on, Claude Code and Antigravity can wait for your replies."],
  ["Can I change models remotely?", "Pair a connector on your computer to change the default model and effort for Claude Code or Codex. Your computer checks for requests without opening an incoming port."],
  ["Can I keep the full session?", "Turn on session archives for Claude Code, Codex or Antigravity. You can open the turns and tool calls alongside the conversation or download a copy."],
];

type Theme = "Sunrise" | "Moonlight";

// Two original app icon proposals, drawn locally at any display density.
function TrailIcon({ theme }: { theme: Theme }) {
  const night = theme === "Moonlight";
  const sky = night ? "#353678" : "#ffd483";
  return (
    <svg viewBox="0 0 100 100" className="trail-icon" aria-hidden="true">
      <rect width="100" height="100" fill={sky} />
      {night ? (
        <>
          <path fill="#fff3bd" d="M69 11a14 14 0 1 0 16 19 15 15 0 0 1-16-19Z" />
          <path fill="white" d="m25 15 1.2 4.8L31 21l-4.8 1.2L25 27l-1.2-4.8L19 21l4.8-1.2ZM47 9l1 3 3 1-3 1-1 3-1-3-3-1 3-1ZM85 37l1 2 2 1-2 1-1 2-1-2-2-1 2-1Z" />
        </>
      ) : (
        <>
          <circle cx="71" cy="28" r="15" fill="#fff9ce" />
          <path d="M9 25h22m-8-7h12m44 22h17" stroke="#ffad60" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      <path fill={night ? "#8884e9" : "#ed8660"} d="M0 57 15 40l9 10 22-25 24 28 9-8 21 19v36H0Z" />
      <path fill={night ? "#d2e6ff" : "#fff8dd"} d="m32 41 14-16 15 18-10-6-6 6-5-6Z" />
      <path fill={night ? "#504faa" : "#398581"} d="M0 45q12 0 35 13 29 10 65-10v52H0Z" />
      <path fill={night ? "#21214f" : "#124c4d"} d="M0 60q46 20 100 0v40H0ZM12 39 1 64h22Zm10 9-8 20h17Zm65-5L75 69h24Z" />
      <path fill={night ? "#91c8fa" : "#ffde96"} d="M53 60q-18 7-2 10c32 6 23 12 5 17q-15 4-9 13H24q-4-12 23-17c22-4 22-7 2-11q-18-4 4-12Z" />
    </svg>
  );
}

function SearchProgress() {
  return (
    <>
      <p className="sample-task"><IconClock aria-hidden /> Running the last 4 tests</p>
      <div className="sample-log">
        <div>38 of 42 passed</div>
        <progress max={42} value={38} aria-label="Tests passed" />
        <code>✓ Short queries<br />✓ Exact matches<br />✓ Empty results</code>
      </div>
      <details><summary>Compare response times</summary><p>Median search time fell from 240 ms to 78 ms with the new index.</p></details>
    </>
  );
}

function ReleaseReport() {
  return (
    <>
      <p className="sample-task"><IconCheck aria-hidden /> Published the release notes</p>
      <div className="sample-report">
        <strong>What’s new in 1.2</strong>
        <p>Search your trail journal offline and find saved hikes by name.</p>
      </div>
      <details><summary>View session activity</summary><ol><li>Read changes since 1.1</li><li>Updated CHANGELOG.md</li><li>Checked all 12 links</li></ol></details>
    </>
  );
}

/** All interactions in this preview stay in the component. */
export function SampleInbox() {
  const [current, setCurrent] = useState(0);
  const [choice, setChoice] = useState<Theme | null>(null);
  const selected = sessions[current]!;
  return (
    <section className="home-wrap home-section" id="sample" tabIndex={-1} aria-labelledby="home-what">
      <h2 id="home-what">Three agents, one inbox</h2>
      <p className="home-sub">Try a design review, follow a test run or read a report. These sample threads are yours to explore.</p>
      <div className="sample-board">
        <div className="sample-inbox">
          <div className="sample-label"><IconInbox aria-hidden />Sample inbox <span>{choice ? "All caught up" : "1 needs you"}</span></div>
          <div role="radiogroup" aria-label="Sample threads">
            {sessions.map(({ title, agent, status, color, icon: Icon }, i) => {
              const answered = i === 0 && choice;
              return (
                <label key={title} className={answered ? "green" : color}>
                  <input type="radio" name="sample" checked={current === i} onChange={() => setCurrent(i)} aria-controls="sample-thread" />
                  <span className="sample-symbol">{answered ? <IconCheck aria-hidden /> : <Icon aria-hidden />}</span>
                  <span><strong>{title}</strong><small>{agent}</small></span>
                  <span className="sample-state">{answered ? "Answered" : status}</span>
                </label>
              );
            })}
          </div>
        </div>
        <div id="sample-thread" key={selected.title} className="sample-thread home-arrive" role="region" aria-label={selected.title}>
          <h3>{selected.agent} <span>· {selected.title}</span></h3>
          {current === 0 ? (
            <>
              <p className="sample-task">Which icon should I use for the app?</p>
              <div className="sample-options">
                {(["Sunrise", "Moonlight"] as const).map(theme => (
                  <button key={theme} type="button" aria-pressed={choice === theme} onClick={() => setChoice(theme)}>
                    <TrailIcon theme={theme} />
                    <span>{choice === theme && <IconCheck aria-hidden />}{theme}</span>
                  </button>
                ))}
              </div>
              <p className="sample-result" role="status">{choice ? <>I’ll use {choice} for the next build.</> : "Choose an icon to try a reply."}</p>
            </>
          ) : current === 1 ? <SearchProgress /> : <ReleaseReport />}
        </div>
      </div>
      <div className="sample-faq">
        {questions.map(([title, answer]) => (
          <details key={title}><summary><IconChevron aria-hidden />{title}</summary><p>{answer}</p></details>
        ))}
      </div>
    </section>
  );
}
