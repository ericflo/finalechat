# Session archives and settings connectors

FinaleChat stores integration websites as immutable artifacts beside a conversation. An artifact contains a self-contained HTML viewer, native source files, and a manifest with SHA-256 hashes and bounded content-addressed chunks. Repeated publication preserves history and reuses unchanged bytes. Downloaded archives remain usable after the original process or machine disappears.

Open **Settings in the conversation header** to change an agent’s models and behavior without leaving the thread. Your account’s integration connects automatically; there is no second pairing approval. Eagent opens its compact Models / Behavior / Prompts / Advanced editor. Antigravity, Claude Code and Codex use focused controls for their declared native settings. Edit a value and tap **Save** once. A local companion publishes typed snapshots and receives durable commands over outbound HTTPS. A publisher token cannot submit human settings commands, and the iframe receives neither token nor general API access.

Custom editors use `finale.settings.read()` for their bounded resource view and `finale.settings.propose(proposal)` to stage a versioned, typed change. Call `finale.settings.clear()` when subsequent form edits invalidate that proposal; this clears the host draft without submitting a command. `finale.settings.onResult(callback)` receives durable command outcomes. Match each result to its proposal and preserve newer local edits when acknowledgements arrive late. Eagent's archive embeds its actual local configuration editor through this transport, including model pickers, prompt and named-configuration controls, and reviewed route tests.

Opening the thread’s settings panel automatically creates a 30-minute editing session for that exact current artifact and resource. New transcript revisions can be published while the editor stays open. Historical pages cannot start a new editing session; expiry, revocation, deletion or a changed runtime generation ends the authorization. FinaleChat retains the editing identifier outside the iframe and records the original source revision on each command. Settings version checks still prevent stale writes, and background refreshes never silently rebase an existing edit set.

Deleting an artifact or its thread also cancels queued commands submitted from that artifact. An already claimed command becomes `unknown`, and its lease and later acknowledgements are fenced: deletion cannot guarantee that a local write had not already happened. Completed results and their audit remain with the settings resource. Commands submitted independently from the resource keep their own authorization.

An adapter may return a `finalechat.settings-undo/v1` review in a successful command's `result.undo`, containing the original `command_id`, a `restore_sha256`, and either the inverse configuration `edits` or a named `resource` review. When its descriptor advertises `settings.undo`, FinaleChat offers **Review undo**. This stages a new command with the current settings version and the reviewed command/digest; submission still requires the trusted action button. The adapter must match that review to its private journal, check the affected values and current grants, and apply the reversal conditionally. Undo never grants permission to overwrite unrelated changes or silently replay a paid action. Eagent implements this contract for settings, prompts and bundles.

## Websites from other integrations

Prepare a directory containing a self-contained HTML entrypoint and the data it reads. Then publish it to the integration's exact session thread:

```sh
finalechat artifact upload ./prepared-website --thread ext:my-agent:SESSION_ID \
  --key inspector --title "Session explorer" --source session.jsonl \
  --dataset ./dataset.json --append-only-sources --json
```

`dataset.json` is an object describing the source format and identity, for example `{"format":"my-agent.events/v1","session_id":"SESSION_ID"}`. Repeat `--source` for recoverable source files and `--context` for provenance files. Add `--settings-entrypoint settings/index.html` when the integration also supplies a settings page. These paths are relative to the prepared directory. The remaining files are retained as assets. Uploading a settings page does not pair a connector or authorize it to write settings.

The CLI copies the prepared files into private staging, computes whole-file and chunk hashes, uploads missing chunks, and commits a revision. It rejects symlinks, unsafe paths, invalid manifests, and files changing during capture. Prepare a dedicated output directory: every file in an unmanifested input directory is included. HTML must already embed its executable JavaScript and CSS and use the [artifact SDK](../sdk/finale-artifact.js) for data access; this command packages files but does not bundle module imports or rewrite a site's network dependencies.

Run the same command again whenever the integration has an update. An unchanged capture reuses its revision. Failed uploads retain the exact capture and idempotency key for retry. `--append-only-sources` prevents a new capture from dropping or rewriting previously published source bytes; omit it for datasets whose files are intentionally replaced. A deleted remote artifact stays deleted until the same upload command includes `--recreate`. The explicit thread, server URL, and artifact key identify the durable publisher state; there is no per-directory chat-thread fallback.

To inspect the portable package before uploading, or publish a manifest an integration already produced:

```sh
finalechat artifact pack ./prepared-website -o ./new-package --source session.jsonl --dataset ./dataset.json
finalechat artifact verify ./new-package
finalechat artifact upload ./new-package --thread ext:my-agent:SESSION_ID --key inspector --append-only-sources
finalechat artifact restore ./new-package -o ./new-source-recovery
```

An existing `manifest.json` is preserved, and only its declared files are copied. Its metadata and roles take precedence, so omit packaging overrides when uploading or repacking it. Source recovery verifies bytes and writes a new directory; it never executes the website or starts an agent.

## Claude Code

The existing hooks/MCP integration remains available:

```sh
finalechat install claude-code
```

To archive a particular project's sessions proactively, run from that project:

```sh
finalechat install claude-code --artifacts --project .
finalechat connector pair claude-code --project . --scope project
```

The installer adds SessionStart, Stop, SessionEnd, SubagentStop, PreCompact and ConfigChange capture notifications alongside the existing chat/status hooks. Hooks register the native transcript and wake a companion; uploading never blocks the hook. The companion periodically copies complete native JSONL records, including the parent's subagent files. An incomplete trailing record is retained locally until it is complete and never corrupts the published revision.

Add `--scope user` or `--scope project_local` to pairing to expose those distinct resources; repeat the flag to pair several. The first scope supplies a session artifact's settings binding. Every paired resource is also accessible directly from FinaleChat's Settings screen. Permission/sandbox fields have a separate capability class. Credentials and executable helper values are excluded from snapshots. Unknown fields are listed as unsupported and preserved in local files.

The adapter distinguishes saved values from defaults resolved through observed user/project/local/managed files. It does not claim to observe cloud/MDM policy or the environment and loaded configuration of another Claude process. Saved model/effort changes are reported for new or resumed sessions, and fields requiring a restart are labeled separately. Claude's native managed policy remains authoritative.

`FINALECHAT_MIRROR=off` disables hook chat mirroring independently of archive registration and the settings companion. Existing remote-mode behavior remains controlled by FinaleChat's remote-mode setting.

Keep the thread titled and summarized: the hooks name a new thread from the project directory, then periodically refresh it with `finalechat retitle` (or `PATCH /threads/{ref}`) carrying an LLM-written 1–2 sentence `description` of where the session stands. A title or summary the user edits in the app is pinned by the service and keeps their text.

## Google Antigravity

Run `finalechat install antigravity` to register the FinaleChat MCP server with `agy` and add the chat hooks to `~/.gemini/config/hooks.json`. Start a new CLI session to load them. Your prompts, replies, tool activity and questions go to the conversation's own thread. With remote mode enabled, phone answers and replies return through the active tool or stop hook. [Google’s hook reference](https://antigravity.google/docs/hooks)

In thread settings, select a model variant to set the model and reasoning effort for future sessions. The choices come from `agy models`. To archive a project's native transcript as well, run `finalechat install antigravity --artifacts --project .` in the project. Use `finalechat artifact export antigravity CONVERSATION_ID -o ./archive` for an offline copy.

For an eagent-hosted session, pick **Antigravity** under **New session** (or `/new antigravity` in Messenger). The relay starts `agy --dangerously-skip-permissions`. Model and effort changes in the relay's thread settings resume the same Antigravity conversation after its current turn.

## Codex

```sh
finalechat install codex
finalechat artifact enable codex --project .
finalechat connector pair codex --project .
```

The installer registers the existing FinaleChat MCP tools through native, conditional configuration edits. Reinstalling preserves unrelated servers and the existing FinaleChat tool approval policy. It forwards the names `FINALECHAT_TOKEN`, `FINALECHAT_URL`, `FINALECHAT_THREAD`, `FINALECHAT_AGENT`, `XDG_CONFIG_HOME` and `XDG_CACHE_HOME` through Codex's MCP environment allowlist, without writing their values into `config.toml`.

Codex calls carrying native turn metadata automatically use `ext:codex:THREAD_ID`, so chat messages and the rollout archive land in the same thread. Explicit tool `thread` arguments and `FINALECHAT_THREAD` take precedence; clients without native metadata can use either to choose the archive's thread. The installer preserves Codex's own [per-tool approval settings](https://learn.chatgpt.com/docs/extend/mcp#other-configuration-options). Interactive Codex can request approval for a chat tool; a headless client with approval policy `never` needs an existing explicit tool approval or rejects that call. Registration does not grant that approval.

 Artifact publication reads native rollout JSONL files for the explicitly opted-in project, matching their native session ID and working directory before capture. It observes both active and archived rollout directories, including existing sessions for that project. MCP chat tools and transcript archival are independent capabilities.

Keep the thread titled and summarized: a new thread starts named from the project directory, then stays fresh with periodic `finalechat retitle` (or `PATCH /threads/{ref}`) carrying an LLM-written 1–2 sentence `description` of where the session stands. A title or summary the user edits in the app is pinned by the service and keeps their text.

Codex settings use the installed App Server's `config/read`, `configRequirements/read`, and conditional `config/batchWrite` APIs. The adapter never rewrites TOML itself. Its current writable scope is **user defaults**; project/profile/managed origins are visible through native provenance and unsupported edits are locked or listed. Model, effort, summary, verbosity, sandbox/approval preferences and other declared fields are typed and validated again locally. Provider choices reference configurations established locally; provider credentials are excluded.

A settings connector does not own unrelated Codex desktop or terminal threads. It reports persistent defaults and unconfirmed runtime adoption, and never sends an empty model turn to change settings. Installed versions lacking the required native APIs fail closed for settings; original exported source files remain independent of those APIs.

## Companion lifecycle

Pairing starts a detached companion after the local scope has been checked. Approval is completed in FinaleChat. For an OS supervisor, pair with `--foreground` and supervise this command instead:

```sh
finalechat connector run claude-code --project /path/to/project
# or
finalechat connector run codex --project /path/to/project
```

`connector start`, `connector stop`, and `connector status` use the same provider/project arguments. A process lock elects one companion per installation. State and scoped credentials are private files under the FinaleChat configuration directory. Network failures retain publication intents and command journals for retry. Stop lets the current operation finish and then disconnects; use **Disconnect and revoke access** in FinaleChat to revoke the credential and pending commands.

Archive uploading can be toggled separately with `artifact enable` / `artifact disable`. Settings commands still work when uploading or chat mirroring is disabled. A continuously running companion is needed for settings changes while the agent is idle. Detached companions are not automatically installed as boot services; an OS supervisor can run the foreground command.

Publishers retain their remote artifact identity. Deleting an artifact or its thread pauses that session's automatic publication; it cannot quietly recreate the record in a new thread. To resume deliberately, use `finalechat artifact publish PROVIDER SESSION_ID --project . --recreate`. The old local publication identity is retained as recovery metadata. `connector status` includes publication conflicts and deletion status.

A lost upload acknowledgement retries the original capture and idempotency key. A competing publisher's newer revision requires a fresh capture that contains every published native source file as an exact byte prefix. Truncated or divergent local histories leave the remote record unchanged. Native archive export/publication continues when settings APIs are unavailable, with the missing settings snapshot explicitly labeled.

## Export, verify and recover native sources

```sh
finalechat artifact track claude-code SESSION_ID --transcript /path/session.jsonl --project .
finalechat artifact track codex THREAD_ID --project .
finalechat artifact publish codex THREAD_ID --project .
finalechat artifact export claude-code SESSION_ID --transcript /path/session.jsonl --project . -o ./new-archive
finalechat artifact export codex THREAD_ID --project . -o ./new-archive
finalechat artifact verify ./new-archive
finalechat artifact restore ./new-archive -o ./new-recovery
```

Codex can resolve a supported stored thread through its native read-only API; an explicit `--transcript` also accepts a matching native rollout. Track registers a session locally; it does not by itself enable proactive uploading. Publish is an explicit one-shot publication and does not change the persistent opt-in.

To view a download offline, extract its ZIP, open `index.html`, and choose the extracted directory. The embedded SDK verifies the chunks it reads using Web Crypto. Native messages, tool inputs/results, subagents, and unknown event types remain available for inspection. The viewer bounds in-memory rendering; the original complete files remain downloadable even when its display limit is reached.

The session container pins the revision you opened. **Follow latest** opts into new snapshots with the same viewer and dataset identity; it pauses for changed viewer files. The shipped viewers retain their section, filters, event position, pagination and scroll across compatible updates. Choose **Viewer for this dataset** to explicitly pair fixed source data with renderer files from another saved revision of the same artifact. Both dataset format and schema must agree. This does not alter stored history: you can download the original archive or a composed archive recording both revision IDs. Composed viewers have no current settings control.

Custom viewers can call `finale.viewState.read()` and `finale.viewState.write(value)` to retain up to 16 KiB of JSON presentation state while the trusted container remains open. Include a state format version and dataset/session identity; validate them before restoring. This state is ephemeral and scoped to the artifact, with no settings or file mutation authority. The SDK caches the immutable manifest for each channel. Built-in viewers display at most 50,000 events, 32 MiB of source records, or 128 source files and label any limited prefix; full files remain downloadable through FinaleChat’s **Saved revisions and files** or **Download archive** controls.

Messages in threads with archives offer **Inspect this moment**. A producer can include `meta.source_anchor` with `dataset_format`, `session_id`, and exactly one of `seq`, `event_id`, `message_id`, or `file` plus `line`. Identifiers are bounded to 200 UTF-8 bytes, and file/line selectors name source files in the selected revision. The SDK's `finale.anchor()` passes the hint into the viewer; an absent or display-limited event is reported explicitly. Eagent and Claude publish native anchors and retain support for older sequence/UUID metadata. Without native metadata, the viewer searches for the exact FinaleChat message ID in captured records, including Codex's recorded MCP send result.

**Find chat message** calls `finale.reveal(anchor)`. FinaleChat resolves it only within the artifact's own thread and offers **Show matching chat message** in trusted UI; the iframe cannot navigate the app on its own. Messages outside the recent page open in a separately labeled selected-message section. Some native events have no mirrored chat message, and some chat messages are absent from a captured transcript; those cases remain explicit.

Verify checks all file and chunk digests without executing the website. Restore copies verified **source** files into a fresh directory and records a recovery manifest. It does not install settings, restore credentials, recreate external tool effects, resume a process, or restore a live settings binding. Native session recovery is distinct from replaying the original workflow's side effects.

## Development

The distributed CLI remains a single Python 3.9+ file using only the standard library. Edit `cli/integrations.py` and `cli/assets/`, then run `python3 scripts/build-cli-integrations.py`. The build embeds those sources and the artifact SDK into `cli/finalechat`; the installed file needs no sibling modules or assets. `make test-cli` checks synchronization and runs the offline adapter tests. Set `FINALECHAT_TEST_NATIVE_CODEX=1` to additionally test the installed Codex configuration APIs using an isolated temporary native home, without model calls.

`make test-browser` runs the artifact SDK, opaque iframe, trusted settings controls and offline corruption checks in Chromium. It starts Vite on a temporary loopback port and mocks every API request, so it needs no account, database or existing server. Install Playwright and its Chromium browser in a separate tools directory, then set `FINALECHAT_PLAYWRIGHT_MODULE` to that installation's `node_modules/playwright/index.mjs`. The test also verifies that iframe staging never submits a command, invalid input clears a previous proposal, long text stays intact, stale edits require explicit review, and delayed acknowledgements preserve newer input.

Eagent publishes a **This session** resource for every running session automatically, from the project's one connector: the settings its descriptor declares (such as its model route and summarizer), applied live by the running harness with generation/version checks and native acknowledgements. These settings apply only to that process; resumed sessions load project defaults. When the session stops, eagent drops its grant and the resource leaves the conversation. Session controls cannot be drafted or queued for a later connection.

## Installed-client regression checks

`make test-native` exercises installed Claude Code and Codex in temporary homes against local fake model and FinaleChat APIs. It checks real local tool execution, Claude hook mirroring and phone answers, Codex MCP authentication and per-call thread routing, exact native source export, resume without rewriting the captured prefix, and preservation of unrelated hooks/settings/MCP registrations on reinstall and uninstall. It also runs the optional native Codex configuration API tests. Missing native clients are skipped. Synthetic provider usage in these fixtures is not a billed model request.

Verified with Claude Code 2.1.263 and Codex 0.153.4. The Claude fixture uses the native streaming input/approval channel to expose `AskUserQuestion`; ordinary print mode does not advertise that interactive tool. A phone answer is delivered as an explained native tool denial, so the model sees the answer and the terminal question does not run. The adapter does not claim to change the running model or effort through saved defaults.

## Capability boundaries

| Integration | Remote defaults | Live controls | Kept local or unavailable |
| --- | --- | --- | --- |
| eagent | Full shared project editor: routes/models/fallbacks, prompts, bundles, scheduling and mirror/archive preferences | Session-scoped settings its descriptor declares (such as its model route), acknowledged by the running harness | Credentials, arbitrary files, and hot changes to model routes |
| Claude Code | Declared user/project/project-local model, effort, presentation, permission and sandbox preferences | Saved defaults only; native runtime adoption remains unconfirmed | Credentials, hooks/helper commands, unknown fields and unobservable cloud/MDM policy |
| Codex | Declared user model, effort, context, presentation, sandbox/approval and history defaults through native APIs | Saved defaults only; no ownership of another desktop/terminal thread | Credentials/MCP helpers, direct project/profile writes and unsupported native values |

Unknown settings remain in their native files. Permission-related preferences require their own paired capability class and remain subject to the native product's policy. Native version and provenance accompany snapshots; a saved result states when the adapter expects the change to take effect without claiming to have observed another process. Archives preserve original session data independently of native settings API availability. Eagent local export also tolerates invalid project defaults and labels its missing settings context; network publication waits for a valid configuration to resolve the intended destination and opt-in.

## Starting a session from the app

An integration whose connector advertises the `session.start` action can be
started from the inbox. **New session** opens a draft that looks like a
thread but exists only in the app: its folder chip chooses where the session
will start (from the directories the integration publishes in its snapshot
under `details.directories`: `root`, `recent`, `children`, `siblings`, or an
absolute path typed in), its Settings button edits the project's own
settings, and nothing is created until the first message is sent. When the
snapshot also lists `details.relay_profiles` (each `{name, agent, label,
model, effort}`, such as `codex` labelled "Codex · GPT-6 Astra xhigh",
default first), the draft offers one chip per profile; the app remembers
the last choice per connector and otherwise picks the first profile. Only
when the action's `relay` parameter is an enum that includes `""` does the
draft also offer the integration itself (no relay) as a choice; otherwise
every start sends `relay`. The **Options** shown are the
action's inputs that apply to the chip chosen (by their `when` on `relay`),
so each agent can have its own model and reasoning effort. That
message is submitted as a trusted command exactly like a settings action:
the browser session creates the command, the connector claims it, starts the
session already configured, and the result reports it (`session_id`,
`thread` as an `ext:` reference, `cwd`, `host` as `in_process` or
`detached`, and `interactive`). The app then opens the thread as soon as the
integration's mirror creates it.

`session.start` is a cost-class action because a session spends model
credit and runs commands on the machine. Its parameters are `prompt` (at
most 32,768 characters), an optional `cwd`, an absolute directory the
session starts in, which the integration checks exists, and an optional
`relay`, a relay profile name (or `""`, if the integration lists it, for no
relay): the integration then starts that agent in a terminal it owns and
passes the user's messages on, and `prompt` may be empty, so the agent
starts and waits. A start without `relay` is the integration's default.
What the integration types to the agent itself appears in the thread as
agent messages with
`meta.kind` `relay_send`, which the app folds to one line. The connector executes each command at most
once: a redelivered command returns the original result, and a claim whose
local journal is missing is reported as `unknown` rather than started
again. A stale `expected_version` is not a reason to refuse it, since
starting a session reads the configuration without changing it.

While a relay runs, eagent keeps thread meta `relay` current (`{name,
agent, profile, label, model, effort, pending, state, autopilot,
autopilot_until}`; `state` is `starting`, `working`, `idle`, `blocked`,
`exited` or `stopped`, `autopilot_until` is RFC 3339 or empty, `model` and
`effort` are what it runs, and `pending` says in words a model or effort
change that waits for its turn to end) and sets it to `null` when none is
left. The app shows it as a header badge ("Codex · working", "Codex ·
autopilot until 10:00 AM") whose menu sends eagent's slash commands as
ordinary user messages, so they appear in the conversation:

- **Model** shows what it runs and sends `/model <model> <effort>`.
- **Switch agent…** is one row for every other agent (`switch_profiles`)
  and sends `/switch <profile>`, or `/switch <profile> <model> <effort>`
  when a model or an effort was chosen (`default` stands for the agent's
  own; a model name with a space is quoted). Both sheets offer the choices
  the project's `session.start` action declares for that agent, its
  `relay_<profile>_model` and `relay_<profile>_effort` inputs.
- `/screen`, `/notify-done`, `/autopilot`, `/autopilot until 10:00`
  (optionally followed by an instruction) and `/autopilot off`.
- At the bottom, each after a confirmation: `/upgrade` (update the CLI,
  then restart), `/restart` and `/stop-relay` (end the agent for good).

`/interrupt` (stop the current step) is not in the menu: while `state` is
`working`, a small stop button sits in the message field, and typing a
message stays possible beside it. There is no update frequency to set:
eagent says what the agent is doing as it goes. Messenger passes any slash
command it does not own to the thread unchanged.
In a relay thread the composer can also say who a message is for and when:
`meta["eagent.route"]` is `agent` or `eagent`, and `meta["eagent.delivery"]`
is `queue`, `interrupt` or `after_turn` (a long press on send offers the
last two). Each is sent only when the user chose it; without them eagent
decides. The snapshot's `details.relays` lists the relays running on that
machine (`{name, target, session, thread, dir, agent, state, created}`,
`state` `working`, `starting`, `blocked`, `idle` or `exited`); the New session draft lists them under
"Running now", and each opens its `thread`.

`meta.relay` also carries `target` (the terminal it runs in), `attach` (the
command that watches it at the desk, which the controls sheet copies) and
`notify_done` (a one-time buzz is armed for the end of the current turn).
eagent keeps thread meta `relay_receipts` for the user's recent messages,
mapping a message id to `sent` (typed into the agent), `delivered` (its
transcript shows the message), `held` (waits for the end of its turn),
`eagent` (kept for eagent) or `failed`; the app shows each as a small line
under the message, with Retry on `failed`. Two more agent message kinds:
`relay_report` is the relayed agent's own final message for a turn,
verbatim, with `duration_ms`, `tools`, `interrupted` and `images` in its
meta, which the app folds to "Codex's report" with a Reply that quotes it.
A report too long for one post comes as several, each with meta `part`
(from 1) and `parts` and the turn's figures on the last; the app labels
each card "part 2 of 3" and leaves out a closing `_(part 2 of 3)_` line.
Something long the agent wrote while it was still working comes the same
way with meta `mid_turn` true and none of the turn's figures; the app marks
that card "while working".
A `relay_screen` is a snapshot of its terminal as a fenced block. The
thread keeps the columns aligned and previews the last 12 lines for
snapshots longer than 16 lines. Expand to search, wrap or enlarge the
full text. Copy includes the entire snapshot.
The `/screen` command requests a snapshot in the thread. While
a live agent is blocked on a prompt, **Show screen** beside its waiting
status sends the same command and leaves your draft intact.
`/notify-done` arms the buzz (the bell beside the badge sends it). In relay
threads the composer shows who gets the next message as a small avatar in
the field; tapping it switches between the agent and eagent, which sends
`eagent.route` `agent` or `eagent`.

Replies to a finished session revive it. A running eagent keeps its own
poll on its thread, but nothing reads a thread once its session has ended,
so `eagent serve` and `eagent connector run` follow the account's event
stream (`GET /events`) and resume a session of theirs when a user message
from the app arrives on its thread, delivering the message (with files, or
as the answer to the question the session stopped on) as the next turn. On
connect and periodically they also sweep threads whose latest message is
the user's and newer than the session's last log write, so a reply sent
while no eagent was running is picked up when one starts.

Eagent advertises the action from every process that holds the project's
connector. `eagent serve` and `eagent connector run` host the new session
in-process, so it stays interactive for as long as they run; a plain
terminal session starts the new session as a batch process of its own,
which runs until the work is done and can be resumed later. An integration
that learns this capability after it was paired extends its own grants on
reconnect (`POST /connectors/{id}/connect` with `requested_grants`), which
needs both the owner's account and the local connector secret and involves
no second pairing.

## Thread settings protocol

`settings-connect.v1` advertises automatic owner registration. Set `connect: true` on `POST /connectors`; older pending installations migrate with account authentication plus their locally held scoped secret through `POST /connectors/{id}/connect`. Revoked installations remain disconnected. Scoped credentials still cannot submit settings commands.

Publish `snapshot.details.thread_external_id` on a session-scoped resource to make it that conversation's own settings, and `snapshot.details.thread_external_ids` on a project resource to offer its defaults in those conversations. `GET /threads/{ref}/settings` lists them session first, only while the connector still holds a grant for the resource: to retire a session's resource, reconnect without its grant. One connector can hold many grants and publish all their resources under its single heartbeat lease; it claims commands for any of them.

The thread panel renders every resource itself, from its descriptor and snapshot: it opens on **This session**, and shows **Project defaults** only when chosen. A resource's own settings website (`PUT /settings-resources/{resource}/website`, reported as `website`) is optional; the panel offers it as "Open … own editor" and never requires it. Settings-only websites use the `agent-settings` artifact key and do not appear among transcript archive buttons.

A descriptor may carry named `suggestions` lists (`{value, label?, group?, detail?, implies?}`), and a string field may point at one with `suggest: {list, group_by?}`: the app then offers those values in a searchable picker (or, for a short list of fixed choices, as a list to tap), while any value the schema allows can still be typed. With `group_by`, a suggestion's `group` is the value of that other field it belongs with, such as a model's provider: the picker shows every group, the current one first, and picking a value picks its group too. `detail` is a second line (a price, what a preset runs). `implies` names the values other fields or inputs of the same form take when this value is chosen and they are left alone, so the app can show what a choice brings before anything is saved or started. The app treats such a choice like a graphics preset: choosing it puts everything it implies back to its values, changing one of them afterwards shows the choice as **Custom** (based on it, saying what changed), and choosing it again starts over from it. On a settings field, choosing it sends the choice itself plus an `unset` for each field it implies that was set separately and can be unset; the agent, applying the choice, gives the rest their implied values unless the same proposal sets them. Saved, a field it implies whose value differs from the implied one keeps the choice reading **Custom**.

Layout is the agent's to declare: a field's `section` is a tab, fields sharing a `group` share a card under that title, and `advanced` fields wait behind a link unless they hold a value of their own. Every field that can be unset offers its default as a choice, so a change can always be taken back.

An action can list `inputs` (`{name, label, description?, suggest?, group?, default?, when?}`): the parameters the app asks the user for, in order, before running it. `default` is what the action uses when the input is left out; it must fit the parameter's schema. `when` limits an input to some values of other parameters (`{"relay": ["claude"]}`): it applies only while each parameter named holds one of the values listed, a parameter left out holding `""`, and the app asks only for the inputs that apply and sends only theirs. New session shows a `session.start` action's inputs as **Options** before the first message, with a summary of what the session will run with, and remembers the choices on the device for the next new session.

## Running sessions and stopping them

While a conversation's session-scoped resource is published with `runtime_known: true` under a held grant by a connected connector, the app counts the session as running: the inbox marks the row **Active** (or names the agent a running relay hands work to, from thread meta `relay`), lists it under the **Active** view, and the thread header says **Active**. `GET /live-sessions` returns the same list. To stop a session from the app, grant the session resource the `session.stop` operation (servers that advertise `session-stop.v1` accept it) and offer it as an action with no parameters, a `label`, and a `description` of what stopping does in your integration's terms. The thread menu, and a relay's controls, then offer it; the app shows the description, queues the command (it expires after 60 seconds), and waits for the result with the mark reading **Stopping…**; only a failure is announced. The thread menu also offers **Stop and archive**: the same stop, with the thread archived at once. If the stop fails and the session is still running, the thread returns to the inbox and the app says why. Acknowledge only after the session has committed to ending, then publish the resource as not running and drop its grant. eagent ends the session as its own web UI's Stop does, stopping any agent the session relays to.

In an agent's own editor opened from the thread, `settings.read` includes `presentation: "thread"`. Custom editors should stage valid changes as the form changes and clear obsolete proposals, leaving the host’s single Save button to submit. Opening and refreshing never submit a command. The host pins an open website while updates are published, and preserves newer drafts through late acknowledgements. Saved defaults are labeled separately from runtime controls.

`node scripts/test-session-stop-browser.mjs` (same environment) checks the running mark, the stop flow, and Stop and archive.

`FINALECHAT_PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/test-thread-settings-browser.mjs` checks the thread panel with synthetic data on phone and desktop: session first, project defaults on request, the not-running state, and one command per Save. To include eagent's own editor page, run eagent's `go run ./scripts/browser-fixture NEW_TEMP_DIRECTORY` and add `EAGENT_SETTINGS_FIXTURE=NEW_TEMP_DIRECTORY/archive`.
