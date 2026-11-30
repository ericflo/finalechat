import { useEffect, useState } from "react";
import { Link } from "../components/Common";
import { ExplainerVideo } from "../components/ExplainerVideo";
import { IconBack, IconCheck, IconMore, IconSettings } from "../components/Icons";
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

  // The agent's next message arrives a moment after its command returns.
  useEffect(() => {
    if (!answer) return;
    const id = window.setTimeout(() => setFollowed(true), 900);
    return () => window.clearTimeout(id);
  }, [answer]);

  const reset = () => {
    setSelected(null);
    setAnswer(null);
    setFollowed(false);
  };

  return (
    <div className="home-demo">
      <div className="home-term" role="group" aria-label="The agent's terminal">
        <div className="home-term-bar" aria-hidden="true">
          <i />
          <i />
          <i />
          <span>the agent's terminal</span>
        </div>
        <div className="home-term-body" aria-live="polite">
          <Cmd parts={["finalechat say", '"Deployed v1.2.0 to staging."']} />
          <Cmd parts={["finalechat ask", '"Promote to production?"', '-o "Ship it"', '-o "Hold"']} />
          {answer ? <div className="out">{answer}</div> : <div className="home-caret" role="img" aria-label="waiting for an answer" />}
          {answer && followed && <Cmd parts={["finalechat say", `"${FOLLOW_UP[answer]}"`]} />}
        </div>
      </div>
      <div className="home-phone" role="group" aria-label="The thread on your phone">
        <div className="home-phone-head">
          <span className="home-phone-icon" aria-hidden="true">
            <IconBack />
          </span>
          <div className="home-phone-title">
            <strong>Release 1.2</strong>
            <span>
              Claude Code <i className="live-dot" aria-hidden="true" /> Active
            </span>
          </div>
          <span className="home-phone-icon" aria-hidden="true">
            <IconSettings />
          </span>
          <span className="home-phone-icon" aria-hidden="true">
            <IconMore />
          </span>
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
            <div className="q-prompt">Promote to production?</div>
            {!answer && (
              <>
                <div className="q-options" role="radiogroup" aria-label="Promote to production?">
                  {OPTIONS.map((o) => (
                    <button key={o} type="button" className={`q-option ${selected === o ? "selected" : ""}`} role="radio" aria-checked={selected === o} onClick={() => setSelected(o)}>
                      <span className="radio">{selected === o && <IconCheck />}</span>
                      <span className="o-label">{o}</span>
                    </button>
                  ))}
                </div>
                <div className="q-actions">
                  <button type="button" className="btn primary q-send" disabled={!selected} onClick={() => setAnswer(selected)}>
                    {selected ? `Send · ${selected}` : "Send answer"}
                  </button>
                </div>
              </>
            )}
            {answer && (
              <div className="q-answer">
                <div className="who">You answered</div>
                <div style={{ fontWeight: 600 }}>{answer}</div>
              </div>
            )}
          </div>
          {answer && followed && (
            <div className="msg agent home-arrive">
              <div className="bubble md">{FOLLOW_UP[answer]}</div>
            </div>
          )}
        </div>
      </div>
      <p className="home-demo-note">
        {answer ? (
          <>
            The command returned with your answer.{" "}
            <button type="button" className="home-linkish" onClick={reset}>
              Ask again
            </button>
          </>
        ) : (
          "Try it: answer on the phone, and the agent's command returns with what you picked."
        )}
      </p>
    </div>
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
    return () => {
      document.title = before;
    };
  }, []);

  const actions = signedIn ? (
    <Link href="/" className="btn primary">
      Open your inbox
    </Link>
  ) : (
    <>
      {canRegister && (
        <Link href="/register" className="btn primary">
          Create an account
        </Link>
      )}
      <Link href="/login" className={canRegister ? "btn" : "btn primary"}>
        Sign in
      </Link>
    </>
  );

  return (
    <div className="home">
      <header className="home-wrap home-nav">
        <Link href={signedIn ? "/homepage" : "/"} className="home-brand">
          <img src="/icons/icon-192.png" alt="" width={32} height={32} />
          Finalechat
        </Link>
        <nav className="home-links" aria-label="Site">
          <Link href="/agents" className="home-plain">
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
            <h1>A remote control for your coding agents</h1>
            <p className="home-lead">Coding agents work for an hour at a time and stop on questions. Finalechat puts them on your phone: one inbox for everything you have running, and questions you answer with a tap.</p>
            <div className="home-cta">{actions}</div>
            <p className="home-also">
              Free to use, and open source. <a href="#self-host">Run your own copy</a> if you prefer.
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

        <section className="home-wrap home-section home-own" id="self-host" aria-labelledby="home-own">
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
