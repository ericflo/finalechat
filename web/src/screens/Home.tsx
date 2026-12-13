import { useEffect, useRef, useState } from "react";
import { CopyButton, Link } from "../components/Common";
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
const INTEGRATIONS = {
  "Claude Code": {
    command: "claude-code",
    detail: "Start a new Claude Code session. Its prompts, replies, questions and activity appear in one thread.",
  },
  Codex: {
    command: "codex",
    detail: "Start a new Codex session and ask it to send you a message with the Finalechat MCP tools.",
  },
  Antigravity: {
    command: "antigravity",
    detail: "Start a new Antigravity CLI session. Follow its tool activity and answer questions from your phone.",
  },
};

type Agent = keyof typeof INTEGRATIONS;
const agents = Object.keys(INTEGRATIONS) as Agent[];
const formats = ["CLI", "cURL"] as const;

function Choices<T extends string>({ label, values, value, onChange }: { label: string; values: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="home-choice" role="radiogroup" aria-label={label}>
      {values.map(v => (
        <label key={v}>
          <input type="radio" name={label} checked={v === value} onChange={() => onChange(v)} />
          {v}
        </label>
      ))}
    </div>
  );
}

function Command({ label, code }: { label: string; code: string }) {
  return (
    <div className="home-command">
      <div className="home-command-head">
        <h3>{label}</h3>
        <CopyButton key={code} text={code} label={`Copy command for ${label}`} className="home-copy" />
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}

/** Keep ordinary origins readable, and quote shell metacharacters on custom hosts. */
function shellOrigin() {
  const { origin } = window.location;
  return /^[a-z0-9:./-]+$/i.test(origin) ? origin : "'" + origin.replaceAll("'", "'\\''") + "'";
}

function QuickStart({ signedIn, canRegister }: { signedIn: boolean; canRegister: boolean }) {
  const [agent, setAgent] = useState<Agent>("Claude Code");
  const integration = INTEGRATIONS[agent];
  const origin = shellOrigin();
  // On a private instance both the installer and the saved login must use
  // this server. Never put a token in the command or the clipboard.
  const custom = origin !== "https://www.finalechat.com";
  const install = `curl -fsSL ${origin}/install.sh | ${custom ? `FINALECHAT_URL=${origin} ` : ""}sh`;
  const login = custom ? `finalechat --url ${origin} login` : "finalechat login";
  return (
    <section className="home-wrap home-section" id="setup" tabIndex={-1} aria-labelledby="home-setup">
      <div className="home-setup home-split">
        <div>
          <h2 id="home-setup">Connect your agent</h2>
          <ol className="home-steps">
            <li>
              <h3>Get an agent token</h3>
              <p>
                {!signedIn && <><Link href={canRegister ? "/register" : "/login"}>{canRegister ? "Create an account" : "Sign in"}</Link>, then </>}
                {signedIn ? "Open" : "open"} <Link href="/settings/agents">Settings → Agents</Link> and create a token.
              </p>
            </li>
            <li>
              <h3>Run the commands in order</h3>
              <p>Use a terminal on the computer that runs your agent. Paste your token when the login prompt appears.</p>
            </li>
            <li aria-live="polite">
              <h3>Open your inbox</h3>
              <p>{integration.detail}</p>
            </li>
          </ol>
        </div>
        <div className="home-install">
          <Choices label="Choose an agent" values={agents} value={agent} onChange={setAgent} />
          <div className="home-commands">
            <Command label="Install the CLI" code={install} />
            <Command label="Sign in" code={login} />
            <Command label={`Connect ${agent}`} code={`finalechat install ${integration.command}`} />
          </div>
          <p className="home-requirement"><IconTerminal aria-hidden="true" /> Python 3.9 or newer · Standard library only</p>
        </div>
      </div>
    </section>
  );
}

function Examples() {
  const [format, setFormat] = useState<typeof formats[number]>("CLI");
  const cli = format === "CLI";
  const base = window.location.origin.replaceAll("'", "'\\''") + "/api/v1/threads/ext:quickstart";
  const curl = (path: string, data?: object) => [
    `curl -fsS '${base}/${path}'`,
    '-H "Authorization: Bearer $FINALECHAT_TOKEN"',
    ...(data ? ["-H 'Content-Type: application/json'", `-d '${JSON.stringify(data)}'`] : []),
  ].join(" \\\n  ");
  const message = "The preview is ready.";
  const prompt = "Which layout should I check first?";
  return (
    <section className="home-wrap home-section home-split home-examples" aria-labelledby="home-calls">
      <div>
        <h2 id="home-calls">Try it from your terminal</h2>
        <p className="home-sub">Send yourself a message, answer a question, then try a free-form reply. All three examples use the same <code>quickstart</code> thread.</p>
        <Choices label="Example format" values={formats} value={format} onChange={setFormat} />
        <p className="home-sub" aria-live="polite">{cli ? <>Run these after signing in with the <Link href="#setup">command-line tool</Link>.</> : <>Set <code>FINALECHAT_TOKEN</code> in your environment before running these requests.</>}</p>
        <div className="home-doc-links"><Link href="/agents">Agent guide →</Link><Link href="/api/">API reference →</Link></div>
      </div>
      <div className="home-commands">
        <Command label="Post a message" code={cli ? `finalechat say -t ext:quickstart "${message}"` : curl("messages", { body: message })} />
        <Command label="Ask a question and wait" code={cli ? `finalechat ask -t ext:quickstart "${prompt}" -o Phone -o Desktop --wait 600` : curl("questions?wait=600", { prompt, options: [{ label: "Phone" }, { label: "Desktop" }] })} />
        <Command label="Wait for your next reply" code={cli ? "finalechat wait -t ext:quickstart --timeout 600" : curl("messages?sender=user&wait=600")} />
      </div>
    </section>
  );
}

export function HomeScreen() {
  const user = useStore((s) => s.user);
  const signup = useStore((s) => s.signup);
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
          <Link href="#setup" className="home-plain home-guide">Set up</Link>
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

        <QuickStart signedIn={signedIn} canRegister={canRegister} />
        <Examples />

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
