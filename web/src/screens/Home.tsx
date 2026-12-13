import { useEffect, useRef, useState } from "react";
import { Link } from "../components/Common";
import { Choices, ExampleCommands, INTEGRATIONS, InstallCommands, type Agent } from "../components/AgentSetup";
import { InstallApp } from "../components/InstallApp";
import { DeviceLink } from "../components/DeviceLink";
import { SampleInbox } from "../components/SampleInbox";
import { ExplainerVideo } from "../components/ExplainerVideo";
import { IconBolt, IconBook, IconBranch, IconCheck, IconChevron, IconClose, IconFile, IconInbox, IconRefresh, IconServer, IconTerminal } from "../components/Icons";
import { useStore } from "../lib/store";
import "./home.css";

const SOURCE = "https://github.com/ericflo/finalechat";
const TITLE = "Finalechat: a remote control for your coding agents";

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
          <span className="nb">{i === 0 ? <b>{part}</b> : part}</span>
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
          <div className="term-result">
            {answer ? <div className="out">{answer}</div> : <div className="home-caret" aria-hidden />}
            <div className="term-next" aria-hidden={!followed}>
              <Cmd parts={["finalechat say", '"' + FOLLOW_UP[answer ?? "Hold"] + '"']} />
            </div>
          </div>
        </div>
      </div>
      <div className="home-phone" role="group" aria-label="The thread on your phone">
        <svg className="demo-wire" viewBox="0 0 96 128" preserveAspectRatio="none" fill="none" aria-hidden>
          <path d="M6 0v98a24 24 0 0 0 24 24h66" strokeWidth="2" strokeDasharray="5 5" />
          {answer && <path className="demo-signal" d="M6 0v98a24 24 0 0 0 24 24h66"
            pathLength="100" strokeLinecap="round" strokeWidth="9" strokeDasharray="1 110" />}
        </svg>
        <div className="home-phone-head">
          <img src="/icons/icon-192.png" alt="" width="32" height="32" />
          <div className="home-phone-title">
            <strong>Release 1.2</strong>
            <span>Claude Code <i className="live-dot" aria-hidden /> <span className="demo-active">Active</span></span>
          </div>
          <span className="home-demo-label">Interactive demo</span>
        </div>
        <div className="home-phone-body">
          <div className="msg agent">
            <div className="bubble md">
              Deployed <strong>v1.2.0</strong> to staging.
            </div>
          </div>
          <div className="demo-exchange">
            <div className="question" inert={!!answer}>
              <div className="q-head"><span className="q-eyebrow">Needs you</span></div>
              <div className="q-prompt" id="demo-prompt">Promote to production?</div>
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
            </div>
            {answer && (
              <div className="demo-answered">
                <div className="question resolved">
                  <div className="q-prompt">Promote to production?</div>
                  <div className="demo-choice"><IconCheck aria-hidden /> You chose {answer}</div>
                </div>
                <div role="status" className="home-response">
                  {followed ? (
                    <div className="msg agent home-arrive">
                      <div className="bubble md">{FOLLOW_UP[answer]}</div>
                    </div>
                  ) : (
                    <span>Claude Code is typing <span className="demo-typing" aria-hidden><i /><i /><i /></span></span>
                  )}
                </div>
                <button ref={replay} type="button" className="home-replay" onClick={reset}>
                  <IconRefresh aria-hidden /> Ask again
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const formats = ["CLI", "cURL"] as const;

function QuickStart({ signedIn, canRegister }: { signedIn: boolean; canRegister: boolean }) {
  const [agent, setAgent] = useState<Agent>("Claude Code");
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
              <p>{INTEGRATIONS[agent].detail}</p>
              <DeviceLink setup />
            </li>
          </ol>
        </div>
        <InstallCommands agent={agent} onChange={setAgent} />
      </div>
    </section>
  );
}

function Examples() {
  const [format, setFormat] = useState<typeof formats[number]>("CLI");
  const cli = format === "CLI";
  return (
    <section className="home-wrap home-section home-split home-examples" id="examples" tabIndex={-1} aria-labelledby="home-calls">
      <div>
        <h2 id="home-calls">Try it from your terminal</h2>
        <p className="home-sub">Send yourself a message, answer a question, then try a free-form reply. All three examples use the same <code>quickstart</code> thread.</p>
        <Choices label="Example format" values={formats} value={format} onChange={setFormat} />
        <p className="home-sub" aria-live="polite">{cli ? <>Run these after signing in with the <Link href="#setup">command-line tool</Link>.</> : <>Set <code>FINALECHAT_TOKEN</code> in your environment before running these requests.</>}</p>
        <div className="home-doc-links"><Link href="/agents">Agent guide →</Link><Link href="/api/">API reference →</Link></div>
      </div>
      <ExampleCommands cli={cli} />
    </section>
  );
}

// A disclosure with ordinary links. Tab moves through the links and out to
// the page, and the router still handles fragments, Back and modified clicks.
function SiteMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      trigger.current?.focus({ preventScroll: true });
    };
    const wide = window.matchMedia("(min-width: 880px)");
    wide.addEventListener("change", close);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("popstate", close);
    return () => {
      wide.removeEventListener("change", close);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("popstate", close);
    };
  }, [open]);

  return (
    <div className="home-menu" ref={root}>
      <button ref={trigger} className="icon-btn" type="button" aria-label="Site menu"
        aria-expanded={open} aria-controls={open ? "site-links" : undefined} onClick={() => setOpen(!open)}>
        {open ? <IconClose aria-hidden /> : (
          <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M3 5.5h18M3 12h18M3 18.5h18" />
          </svg>
        )}
      </button>
      {open && (
        <div className="home-menu-links" id="site-links">
          <Link href="#sample" className="home-menu-inbox" onClick={close}>
            <IconInbox aria-hidden />
            <span>Try the inbox<small>Explore three sample sessions</small></span>
            <IconChevron aria-hidden />
          </Link>
          <Link href="#setup" onClick={close}><IconBolt aria-hidden />Connect an agent</Link>
          <Link href="#examples" onClick={close}><IconTerminal aria-hidden />CLI and cURL examples</Link>
          <Link href="#self-host" onClick={close}><IconServer aria-hidden />Host it yourself</Link>
          <hr />
          <Link href="/agents" onClick={close}><IconBook aria-hidden />Agent guide</Link>
          <Link href="/api/" onClick={close}><IconFile aria-hidden />API reference</Link>
          <a href={SOURCE} target="_blank" rel="noopener" onClick={close}>
            <IconBranch aria-hidden />Source on GitHub <span aria-hidden>↗</span>
          </a>
        </div>
      )}
    </div>
  );
}

/** The page a signed-out visitor lands on, and /homepage for anyone. */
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
          <Link href="#sample" className="home-plain home-tour">Try inbox</Link>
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
          <SiteMenu />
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

        <SampleInbox />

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
          <InstallApp placement="footer" />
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
