import { useEffect, useRef, useState } from "react";
import { Link } from "../components/Common";
import { ExplainerVideo } from "../components/ExplainerVideo";
import { IconCheck, IconRefresh, IconTerminal } from "../components/Icons";
import { useStore } from "../lib/store";
import "./home.css";

const SOURCE = "https://github.com/ericflo/finalechat";
const TITLE = "Finalechat: a remote control for your coding agents";

const FEATURES: [string, string][] = [
  ["One inbox for every agent", "Each session is a thread. The ones waiting on you sit at the top."],
  ["Questions you answer with a tap", "The agent asks and waits. You pick an option or type, and its call returns with your answer."],
  ["A buzz only when it matters", "Ordinary messages arrive quietly. Questions, and messages an agent marks important, notify you."],
  ["See what it is doing", "A live status line shows the current step and how long it has run. It expires on its own, so a dead agent never looks busy."],
  ["Reply from wherever you are", "With remote mode on, Claude Code and Antigravity wait for your replies from the phone."],
  ["Screenshots and files, both ways", "Agents attach what they see. You send photos and files back."],
  ["The whole session, kept", "Claude Code, Codex and Antigravity can publish a session, every turn and tool call, as a small site beside its thread."],
  ["Settings from the phone", "A connector on your machine takes commands from a queue, so you can change the default model and effort of Claude Code or Codex. The machine never accepts a connection."],
];

type Pick = "Ship it" | "Hold";
const OPTIONS: Pick[] = ["Ship it", "Hold"];
const FOLLOW_UP: Record<Pick, string> = { "Ship it": "Promoting v1.2.0 to production.", Hold: "Holding. Staging stays as it is." };

/** One command at the terminal's prompt. Each part stays whole when the line
 *  wraps, so a narrow screen breaks between arguments and not inside one. */
function Cmd({ parts }: { parts: string[] }) {
  return (
    <div className="cmd">
      <span className="p">$ </span>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && " "}
          <span className="nb">{part}</span>
        </span>
      ))}
    </div>
  );
}

/** The loop the product exists for, small enough to try: an agent's command
 *  blocks on a question, the phone answers it, the command returns. Nothing
 *  here talks to the server. */
function Demo() {
  const [selected, setSelected] = useState<Pick | null>(null);
  const [answer, setAnswer] = useState<Pick | null>(null);
  const [followed, setFollowed] = useState(false);
  const firstChoice = useRef<HTMLInputElement>(null);
  const replay = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current) return;
    (answer ? replay.current : firstChoice.current)?.focus({ preventScroll: true });
    moveFocus.current = false;
  }, [answer]);

  // The agent's next message arrives a moment after its command returns.
  useEffect(() => {
    if (!answer) return;
    const id = window.setTimeout(() => setFollowed(true), 900);
    return () => window.clearTimeout(id);
  }, [answer]);

  const reset = () => {
    moveFocus.current = true;
    setSelected(null);
    setAnswer(null);
    setFollowed(false);
  };

  return (
    <section className="home-demo" aria-label="Interactive demo">
      <div className="home-term" role="group" aria-label="The agent's terminal">
        <div className="home-term-bar">
          <IconTerminal aria-hidden />
          Agent terminal
          <span className={answer ? "received" : ""}>{answer ? "Answer received" : "Waiting for you"}</span>
        </div>
        <div className="home-term-body">
          <Cmd parts={["finalechat say", '"Deployed v1.2.0 to staging."']} />
          <Cmd parts={["finalechat ask", '"Promote to production?"', '-o "Ship it"', '-o "Hold"']} />
          {answer ? <div className="out">{answer}</div> : <div className="home-caret" aria-hidden />}
          {answer && followed && <Cmd parts={["finalechat say", `"${FOLLOW_UP[answer]}"`]} />}
        </div>
      </div>
      <div className="home-phone" role="group" aria-label="The thread on your phone">
        <div className="home-phone-head">
          <img src="/icons/icon-192.png" alt="" width="32" height="32" />
          <div className="home-phone-title">
            <strong>Release 1.2</strong>
            <span>Claude Code <i className="live-dot" aria-hidden /> Active</span>
          </div>
          <span className="home-demo-label">Interactive demo</span>
        </div>
        <div className="home-phone-body">
          <div className="msg agent">
            <div className="bubble md">
              Deployed <strong>v1.2.0</strong> to staging.
            </div>
          </div>
          <div className={`question ${answer ? "resolved" : ""}`}>
            <div className="q-head">
              <span className={`q-eyebrow ${answer ? "muted" : ""}`}>{answer ? "Answered" : "Needs you"}</span>
            </div>
            <div className="q-prompt" id="demo-prompt">Promote to production?</div>
            {!answer ? (
              <>
                <div className="q-options" role="radiogroup" aria-labelledby="demo-prompt">
                  {OPTIONS.map((o, index) => (
                    <label key={o} className={`q-option ${selected === o ? "selected" : ""}`}>
                      <input type="radio" name="demo-choice" value={o} ref={index === 0 ? firstChoice : undefined}
                        checked={selected === o} onChange={() => setSelected(o)} />
                      <span className="radio" aria-hidden>{selected === o && <IconCheck />}</span>
                      <span className="o-label">{o}</span>
                    </label>
                  ))}
                </div>
                <div className="q-actions">
                  <button type="button" className="btn primary q-send" disabled={!selected} onClick={() => {
                    moveFocus.current = true;
                    setAnswer(selected);
                  }}>
                    {selected ? `Send · ${selected}` : "Send answer"}
                  </button>
                </div>
              </>
            ) : (
              <div className="q-answer"><IconCheck aria-hidden /> You chose {answer}</div>
            )}
          </div>
          <div role="status" className="home-response">
            {answer && (followed ? (
              <div className="msg agent home-arrive">
                <div className="bubble md">{FOLLOW_UP[answer]}</div>
              </div>
            ) : "Claude Code is typing…")}
          </div>
          {answer && (
            <button ref={replay} type="button" className="home-replay" onClick={reset}>
              <IconRefresh aria-hidden /> Ask again
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** The page a signed-out visitor lands on, and /homepage for anyone. */
export function HomeScreen() {
  const user = useStore((s) => s.user);
  const signup = useStore((s) => s.signup);
  const origin = window.location.origin;
  const signedIn = !!user;
  const canRegister = signup !== "closed";

  useEffect(() => {
    const before = document.title;
    document.title = TITLE;
    // For a direct link the browser may have looked for the fragment
    // before the auth check finished and this page mounted.
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    return () => {
      document.title = before;
    };
  }, []);

  const action = signedIn ? (
    <Link href="/" className="btn primary">
      Open your inbox
    </Link>
  ) : (
    <Link href={canRegister ? "/register" : "/login"} className="btn primary">
      {canRegister ? "Create account" : "Sign in"}
    </Link>
  );

  return (
    <div className="home">
      <header className="home-wrap home-nav">
        <Link href={signedIn ? "/homepage" : "/"} className="home-brand">
          <img src="/icons/icon-192.png" alt="" width={32} height={32} />
          Finalechat
        </Link>
        <nav className="home-links" aria-label="Site">
          <Link href="/agents" className="home-plain home-guide">
            Agent guide
          </Link>
          <Link href="/api/" className="home-plain">
            API
          </Link>
          <a href={SOURCE} className="home-plain" target="_blank" rel="noopener">
            Source
          </a>
          {signedIn ? (
            <Link href="/" className="btn primary small">
              Open inbox
            </Link>
          ) : (
            <>
              <Link href="/login" className={canRegister ? "btn small" : "btn primary small"}>
                Sign in
              </Link>
              {canRegister && (
                <Link href="/register" className="btn primary small home-nav-register">
                  Create account
                </Link>
              )}
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="home-wrap home-hero">
          <div className="home-pitch">
            <h1>Coding agents <span>in your pocket.</span></h1>
            <p className="home-lead">Step away from the terminal. Follow every session in one inbox and answer your agents’ questions from your phone.</p>
            <div className="home-cta">
              {action}
              <Link href="#explainer" className="home-watch">
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M10 7.8v8.4l6.5-4.2z" fill="currentColor" />
                </svg>
                Watch video
              </Link>
            </div>
            <p className="home-also">
              Free and open source. <Link href="#self-host">Host it yourself →</Link>
            </p>
          </div>
          <Demo />
        </section>

        <ExplainerVideo />

        <section className="home-wrap home-section" aria-labelledby="home-what">
          <h2 id="home-what">What it does</h2>
          <ul className="home-grid">
            {FEATURES.map(([title, text]) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="home-wrap home-section home-split" aria-labelledby="home-calls">
          <div>
            <h2 id="home-calls">Three calls</h2>
            <p className="home-sub">Finalechat is a chat screen that takes orders over HTTP, so any agent, harness or shell script can drive it. Three calls cover almost everything.</p>
            <p className="home-sub">A thread is named by an ID the caller chooses, and is made on first use. Each call carries a token from Settings.</p>
            <p className="home-sub">
              The <Link href="/agents">agent guide</Link> is written for agents to read, and the <Link href="/api/">API reference</Link> has the rest.
            </p>
          </div>
          <ol className="home-calls">
            <li>
              <h3>Post a message</h3>
              <pre>
                <b>POST</b> /api/v1/threads/ext:release<wbr />/messages{"\n"}
                {`{"body": "Deployed v1.2.0 to staging."}`}
              </pre>
            </li>
            <li>
              <h3>Ask, and wait for the answer</h3>
              <pre>
                <b>POST</b> /api/v1/threads/ext:release<wbr />/questions<wbr />?wait=600{"\n"}
                {`{"prompt": "Promote to production?",\n "options": [{"label": "Ship it"}, {"label": "Hold"}]}`}
              </pre>
            </li>
            <li>
              <h3>Wait for the next reply</h3>
              <pre>
                <b>GET</b> /api/v1/threads/ext:release<wbr />/messages<wbr />?sender=user&amp;wait=600
              </pre>
            </li>
          </ol>
        </section>

        <section className="home-wrap home-section home-split" aria-labelledby="home-setup">
          <div>
            <h2 id="home-setup">Set it up</h2>
            <ol className="home-steps">
              <li>{signedIn ? "Add Finalechat to your phone's home screen." : "Create an account, and add Finalechat to your phone's home screen."}</li>
              <li>Make a token under Settings → Agents.</li>
              <li>Install the command-line tool and the hooks for your agent.</li>
            </ol>
            <p className="home-sub">The hooks mirror a whole Claude Code session to your phone: prompts, replies, questions and a live status line. The same command sets up Codex and Antigravity.</p>
          </div>
          <div className="home-calls">
            <pre>{`curl -fsSL ${origin}/install.sh | sh
finalechat login fc_...
finalechat install claude-code`}</pre>
            <p className="home-sub">The tool is one Python file that needs only the standard library. It is also an MCP server, so an agent can use the same calls as tools.</p>
          </div>
        </section>

        <section className="home-wrap home-section home-own" id="self-host" tabIndex={-1} aria-labelledby="home-own">
          <div>
            <h2 id="home-own">Run your own copy</h2>
            <p className="home-sub">Finalechat is open source under the MIT licence. A copy of your own is one binary and PostgreSQL 16, and the server is sized to run in 256 MiB of memory.</p>
          </div>
          <div className="home-cta">
            <a href={SOURCE} className="btn" target="_blank" rel="noopener">
              Source on GitHub →
            </a>
            {!signedIn && canRegister && (
              <Link href="/register" className="btn primary">
                Or create an account here
              </Link>
            )}
          </div>
        </section>
      </main>

      <footer className="home-wrap home-foot">
        <span>Finalechat</span>
        <nav aria-label="Footer">
          <Link href="/agents">Agent guide</Link>
          <Link href="/api/">API reference</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <a href={SOURCE} target="_blank" rel="noopener">
            Source
          </a>
        </nav>
      </footer>
    </div>
  );
}
