import { CopyButton } from "./Common";
import { IconTerminal } from "./Icons";
import "./setup.css";

export const INTEGRATIONS = {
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

export type Agent = keyof typeof INTEGRATIONS;
const agents = Object.keys(INTEGRATIONS) as Agent[];

export function Choices<T extends string>({ label, values, value, onChange }: { label: string; values: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="setup-choice" role="radiogroup" aria-label={label}>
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
    <div className="setup-command">
      <div className="setup-command-head">
        <h3>{label}</h3>
        <CopyButton key={code} text={code} label={`Copy command for ${label}`} className="setup-copy" />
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

export function InstallCommands({ agent, onChange }: { agent: Agent; onChange: (agent: Agent) => void }) {
  const integration = INTEGRATIONS[agent];
  const origin = shellOrigin();
  // On a private instance both the installer and the saved login must use
  // this server. Never put a token in the command or the clipboard.
  const custom = origin !== "https://www.finalechat.com";
  const install = `curl -fsSL ${origin}/install.sh | ${custom ? `FINALECHAT_URL=${origin} ` : ""}sh`;
  const login = custom ? `finalechat --url ${origin} login` : "finalechat login";
  return (
    <div className="setup-install">
      <Choices label="Choose an agent" values={agents} value={agent} onChange={onChange} />
      <div className="setup-commands">
        <Command label="Install the CLI" code={install} />
        <Command label="Sign in" code={login} />
        <Command label={`Connect ${agent}`} code={`finalechat install ${integration.command}`} />
      </div>
      <p className="setup-requirement"><IconTerminal aria-hidden="true" /> Python 3.9 or newer · Standard library only</p>
    </div>
  );
}

export function ExampleCommands({ cli, environment = false }: { cli: boolean; environment?: boolean }) {
  const base = window.location.origin.replaceAll("'", "'\\''") + "/api/v1/threads/ext:quickstart";
  const curl = (path: string, data?: object) => [
    `curl -fsS '${base}/${path}'`,
    '-H "Authorization: Bearer $FINALECHAT_TOKEN"',
    ...(data ? ["-H 'Content-Type: application/json'", `-d '${JSON.stringify(data)}'`] : []),
  ].join(" \\\n  ");
  const message = "The preview is ready.";
  const prompt = "Which layout should I check first?";
  return (
    <div className="setup-commands">
      {environment && <Command label="Set up your shell (Bash or Zsh)"
        code={`printf 'Agent token: ' && read -rs FINALECHAT_TOKEN && printf '\\n' && export FINALECHAT_TOKEN FINALECHAT_URL=${shellOrigin()}`} />}
      <Command label="Post a message" code={cli ? `finalechat say -t ext:quickstart "${message}"` : curl("messages", { body: message })} />
      <Command label="Ask a question and wait" code={cli ? `finalechat ask -t ext:quickstart "${prompt}" -o Phone -o Desktop --wait 600` : curl("questions?wait=600", { prompt, options: [{ label: "Phone" }, { label: "Desktop" }] })} />
      <Command label="Wait for your next reply" code={cli ? "finalechat wait -t ext:quickstart --timeout 600" : curl("messages?sender=user&wait=600")} />
    </div>
  );
}
