# dsh-docs-guard

**English** · [Русский](README.md) · [简体中文](README.zh.md)

The **Documentation** button in the DeepSeek Harness input bar checks whether
the project documentation matches the code, shows the evidence of a mismatch,
and hands the agent a task to bring the docs to the current state. History goes
to `CHANGELOG.md`, not into the docs.

No slash commands and no terminal: a click on the button runs a check, a click
on **Hand off to agent** sends the task to the current session.

## Interface language

The **EN → 中文 → RU** switch in the panel header changes labels, status lines,
hints, buttons, check titles and the text of the task sent to the agent. The
choice is stored in the browser (`dsh-docs-guard.lang`); the default is
English. Finding messages are produced by the host and arrive in Russian.

## What you see

- **Button** — in the right group of the input bar, between the model picker and
  send. A red circle with a number — how many discrepancies; amber — how many
  hints (for example, a service is not mentioned in the docs); a green check —
  everything matches.
- **Panel** — a list of checks with findings: file and exact line. At the bottom
  **Check again**, **Audit** and **Hand off to agent**.
- **Hand off to agent** — sends not "fix the docs" but an evidence bundle: what
  lagged, in which files, by how much, with dates and commits. Plus rules:
  describe only the current state, keep history in the changelog, check numbers
  against the code.
- **Audit** — the agent walks through the docs and cards and compares the prose
  with the code even when there are no mechanical discrepancies. This is the
  only way to catch semantic drift (for example, "five modules" became six).
- **Auto-check** — when the agent finishes an answer, the plugin asks the host
  whether the project changed; if it did, the check runs by itself and the
  findings stay on the badge until fixed. Nothing pops up over the work.

## Documentation storage canon

A project has one root `docs/`. The top-level sections are fixed; no other
directories appear there:

```text
docs/
  README.md          # map: links to every document
  architecture.md    # architecture overview
  modules/           # cards of modules, services, containers
  operations/        # start, deploy, recovery
  reference/         # addresses, variables, API
  agents/            # instructions for agents
  plans/             # current plans
  adr/               # decisions (dated)
  handoff/           # handoffs (dated)
  incidents/         # postmortems (dated)
  ideas/             # ideas and drafts
  mockups/           # mockups and images
```

Only `README.md` and `architecture.md` are allowed in the root of `docs/`; the
other sections hold `.md`; non-markdown files are allowed only in `mockups/`.
File names are lowercase Latin, digits, hyphen and dot.

Every document in a section requires a YAML header `type:` matching the
section: `module`, `operation`, `reference`, `agent`, `plan`, `adr`, `handoff`,
`incident`, `idea`, `mockup`. Documents in `modules/`, `operations/` and
`reference/` also require a non-empty `sources:` list — what exactly the card
describes. Every top-level code directory must be covered by at least one card
through `sources:` or explicitly excluded in `.docs-guard.json`.

`docs/README.md` is the map: every `.md` document in `docs/`, except the map
itself, must have a link. Dates and history are allowed in artifacts (`plans/`,
`ideas/`, `adr/`, `handoff/`, `incidents/`, `mockups/`) and dated files; the
description of the current state has none.

### Header of every document

At the very start of every `.md` document under `docs/` (after the YAML header,
if any) — three short human-language answers so the first lines show whether
this is the right file:

```md
**What this is:** a card of the quotes collector.
**What it describes:** how `collector` fetches and stores data.
**Why it is needed:** to know where the data comes from and what to change on failure.
```

The order of questions is fixed; answers are one line. The check catches a
missing answer, an empty answer and a too-long answer (a hint).

### What counts as the current state

Only `architecture.md`, `modules/`, `operations/`, `reference/` and `agents/`.
Ideas, plans, decisions, handoffs, postmortems and mockups are artifacts: they
do not have to match the code, they must not be "fixed" to the code or
rewritten as a description of "how it is now". Fact, source and drift checks
look only at the description of the current state; artifacts are checked for
structure, header and links.

## Card: what it describes

A module, service or container card starts with a `sources:` header — the list
of files and directories it describes. The check compares the history of the
card and its sources: if the code changed after the last edit of the card, the
card almost certainly describes a past state.

```md
---
sources:
  - collector/
  - docker-compose.yaml
---

# Container `tinvest-collector`
...
```

If a card in `docs/modules/containers/` has no such header — that is a hint:
the lag of such a doc cannot be tracked. A new card gets the header from the
agent.

## Checks

The set is common to any project; a check with nothing to attach to honestly
says "not applicable" instead of inventing a discrepancy.

| Check | What it catches |
|---|---|
| Project rules | whether `AGENTS.md` exists |
| Documentation structure | disallowed sections and files in the root of `docs/`, wrong names, missing `type:`/`sources:` |
| Document header | missing "What this is / What it describes / Why it is needed" answers, an empty or too-long answer |
| Architecture match | a code directory described by no card and not excluded in `.docs-guard.json` |
| Documentation map | `docs/README.md` has no link to some document |
| Changelog | an entry for today; a missing file when rules exist is a finding |
| Documentation links | dead links in `*.md` |
| History in documentation | descriptions of a past state instead of the current one is an error; bare dates are a hint. Dated artifacts (a report `docs/reviews/2026-11-14-…`, a handoff `docs/handoff/2026-11-22_…`) are skipped entirely: a date there is part of the content, not a trace of history |
| Environment variables | `.env.example` vs `AGENTS.md`: described/declared/read |
| Addresses in code | hard-coded IPs, localhost, ports in working code |
| Variables without defaults | `os.environ.get(NAME, "default")`: an address or port in a default is an error, another value is a hint |
| Names and numbers | compose services not described; ports in docs that are not in code; variables in docs that are not in code |
| Container cards | empty cards and links from them into nowhere |
| Cards and sources | the source code changed after the card (with dates and commits) |
| Python environment | old system python, missing pyyaml |
| Code and docs together | code changed while docs and changelog did not: this is an **error**, not a hint |
| Docs do not lag behind code | how many code commits passed after the last docs edit |

The plugin only reads: it writes no files, commits nothing, never calls git with
mutating commands and never goes online.

## Tool for the agent

The plugin registers the tool `docs_guard_check` — the agent can check itself
in the same turn. The task from the panel asks exactly that: "after edits, run
docs_guard_check and make sure no discrepancies remain".

## Project configuration (optional)

In the project root you can put `.docs-guard.json`:

```json
{
  "ignore": ["docs/tinvest_api/", "gnome-connections-46.0/"],
  "disable": ["cards", "python"]
}
```

- `ignore` — path prefixes the plugin does not look at: API exports, third-party
  code, archive directories.
- `disable` — IDs of checks not needed in the project.

## Installation

Package: `@mpinaev/dsh-docs-guard`, repository:
<https://github.com/mpinaev/dsh-docs-guard>.

Install it into the `web` profile and enable the bundle `@mpinaev/dsh-docs-guard`
under **Plugins**:

```sh
dsh plugin --profile web add @mpinaev/dsh-docs-guard
```

After installation, restart `dsh web` (the host half is read at startup); the
client half is picked up on page reload. The `maxErrors` setting lives in the
profile's `cordis.patch.yml` under id `docs-guard`; the default is 40.

For local development, connect the repository with a line in
`~/.dsh/profiles/<profile>/cordis.patch.yml`:

```yaml
- insert:
    - id: docs-guard
      name: /absolute/path/to/dsh-docs-guard/index.js
      config:
        maxErrors: 40
```

## Compatibility

| DSH version | State |
|---|---|
| `0.3.0-rc.3` … `<0.4.0` | supported |
| `0.4.0-rc.1` … `<0.5.0` | supported, `0.4.0-rc.1` verified live |

DSH disables the plugin when its declared range does not cover the running
version. The range is declared in `engines.dsh`.

## How it works

- `index.js` — host: the route `GET /docs-guard/api/check` and the tool
  `docs_guard_check`. It takes the project directory from
  `sessions.get(sessionId).header.cwd`; the browser path is only a fallback when
  the session is unloaded. The route is protected by the service header
  `x-dsh-docs-guard` (only `client.js` sends it) and a same-origin check.
- `checks.js` — the checks themselves; pure functions over the project
  directory. Per run the tree is walked and files are read once, and the commit
  history for cards is taken with one `git log`.
- `checks-worker.mjs` — runs the checks in a separate thread: walking a large
  project does not occupy the host event loop, the UI and sessions do not freeze.
- `client.js` — the button, panel and auto-check. Registered in the slot
  `conversation.input.right`. The panel is rendered through a portal so the
  composer does not clip it. **Hand off to agent** and **Audit** put the task
  into the input and submit it with the usual `inputActions.submit()`; if the
  input already has a draft, the buttons are disabled — someone else's text is
  never overwritten.

## Speed

The report is cached by a tree fingerprint: `HEAD`, `git status` and (outside
git) file size and modification time. While the tree has not changed, a repeat
run reads the finished report (fractions of a second) instead of walking the
project. That is why the auto-check after an agent answer costs almost nothing,
even when the project is edited all day.

Measurement on tinvest-hunter (289 markdown files, ~292 code files): the full
set of checks in a separate process — 4.4 s before the changes and 1.5 s after;
through the route before the changes — 40 s, because the check ran on the host
event loop.

## Checking without a restart

```bash
cd dsh-docs-guard
npm test                           # smoke and client smoke
node --check client.js             # client-side syntax
```

`smoke.mjs` builds temporary projects (matching, with discrepancies, with git
history), checks findings and hints, registration of the host route and the
`docs_guard_check` tool, including a real tool call and its render, the tree
fingerprint cache and cache reset after a doc edit.

The interface mockup is in the repository — `mockup.html` and `mockup.png`; it
shows the panel version without the Audit button.

## Limitations

- Works only in the DSH Web profile (browser button).
- **Hand off to agent** edits only through a normal agent turn: the plugin does
  not change files itself, so the fix is visible in the session history and can
  be verified.
- The script does not read prose: semantic drift without code changes is caught
  only by **Audit**, so it is worth running before a release, not after every
  small change.
- When the session is busy, the task buttons are disabled: a task does not get
  queued without the owner's knowledge.
