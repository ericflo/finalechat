import { useEffect, useState, type FormEvent } from "react";
import { Link } from "../components/Common";
import { IconCheck } from "../components/Icons";
import { navigate, type Route } from "../lib/router";
import { register, signIn, useStore } from "../lib/store";
import { resyncPushSubscription } from "../lib/push";

// Keep a deep link local to this navigation, including when the visitor
// switches between the two forms. A fresh sign-in has no pending redirect.
export function authDestination({ path, search }: Route): string {
  const next = path === "/login" || path === "/register" ? search.get("next") : window.location.href;
  if (!next) return "/";
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin === window.location.origin && /^\/(?:t\/|settings(?:\/|$)|new(?:\/|$)|$)/.test(url.pathname)) {
      return url.pathname + url.search + url.hash;
    }
  } catch {
    // A malformed link can still take the visitor to the inbox.
  }
  return "/";
}

export function AuthRedirect({ destination }: { destination: string }) {
  useEffect(() => {
    if (location.pathname === "/login" || location.pathname === "/register") navigate(destination, { replace: true });
  }, [destination]);
  return null;
}

export function AuthScreen({ mode, destination }: { mode: "login" | "register"; destination: string }) {
  const signup = useStore((s) => s.signup);
  const [email, setEmail] = useState("");
  const registering = mode === "register";
  const closed = registering && signup === "closed";
  const suffix = destination === "/" ? "" : "?next=" + encodeURIComponent(destination);
  const login = "/login" + suffix;
  const heading = closed ? "Registration is closed" : registering ? "Create your account" : "Sign in";
  const context = destination.startsWith("/t/") ? "your conversation" : destination.startsWith("/settings") ? "settings" : destination.startsWith("/new") ? "your new session" : null;

  return (
    <main className="centered auth-page">
      <div className="card auth-card">
        <Link href="/homepage" className="brand" aria-label="Finalechat home">
          <img src="/icons/icon-192.png" alt="" width={34} height={34} />
          Finalechat
        </Link>
        <h1>{heading}</h1>
        {closed ? (
          <>
            <p className="auth-intro">This server only accepts existing accounts.</p>
            <Link href={login} className="btn primary block">Sign in</Link>
          </>
        ) : (
          <>
            {context && <p className="auth-intro">You’ll go straight to {context}.</p>}
            <AuthForm key={mode} registering={registering} email={email} setEmail={setEmail} />
            <div className="auth-foot">
              {registering ? (
                <>Already have an account? <Link href={login}>Sign in</Link></>
              ) : signup !== "closed" ? (
                <>New here? <Link href={"/register" + suffix}>Create an account</Link></>
              ) : (
                <Link href="/agents">Read the agent guide</Link>
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}

// Only the email address carries over when changing modes. A new form
// starts with an empty, hidden password and no previous submission error.
function AuthForm({ registering, email, setEmail }: { registering: boolean; email: string; setEmail: (value: string) => void }) {
  const signup = useStore((s) => s.signup);
  const [password, setPassword] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [name, setName] = useState("");
  const [invite, setInvite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const longEnough = password.length >= 10;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setRevealed(false);
    setBusy(true);
    try {
      if (registering) {
        await register({ email, password, display_name: name, invite_code: invite || undefined });
      } else {
        await signIn(email, password);
      }
      void resyncPushSubscription();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} onInput={() => setError(null)} aria-busy={busy}>
      {registering && signup === "first" && <p className="callout accent">You are creating the first account on this server. Registration closes after this.</p>}
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false}
          required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus={window.matchMedia("(pointer: fine)").matches} />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <div className="auth-password">
          <input id="password" type={revealed ? "text" : "password"} autoComplete={registering ? "new-password" : "current-password"}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} required minLength={registering ? 10 : undefined}
            value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="password-help"
            onKeyDown={(e) => setCapsLock(e.getModifierState("CapsLock"))} onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
            onBlur={() => setCapsLock(false)} />
          <button type="button" aria-label={revealed ? "Hide password" : "Show password"}
            onMouseDown={(e) => e.preventDefault()} onClick={() => setRevealed(!revealed)}>{revealed ? "Hide" : "Show"}</button>
        </div>
        <div id="password-help" className="help" role="status">
          {registering && <span className={longEnough ? "met" : ""}>{longEnough && <IconCheck aria-hidden="true" />}At least 10 characters</span>}
          {capsLock && <strong>Caps Lock is on</strong>}
        </div>
      </div>
      {registering && (
        <div className="field">
          <label htmlFor="name">Your name <span>(optional)</span></label>
          <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </div>
      )}
      {registering && signup === "invite" && (
        <div className="field">
          <label htmlFor="invite">Invite code</label>
          <input id="invite" required autoCapitalize="none" autoComplete="off" spellCheck={false} value={invite} onChange={(e) => setInvite(e.target.value)} />
        </div>
      )}
      {registering && (
        <p className="auth-terms">
          By creating an account you agree to the <Link href="/terms">Terms of Service</Link> and <Link href="/privacy">Privacy Policy</Link>.
        </p>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="btn primary block" disabled={busy}>
        {registering ? busy ? "Creating account…" : "Create account" : busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
