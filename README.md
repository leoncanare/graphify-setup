<div align="center">

<img src="assets/banner.png?v=5" alt="graphify-setup" width="480">

**Graph integrated into your workflow**

<br>

The assistant queries the code graph instead of exhaustively searching the repository.<br>
Fewer searches, lower token use, and more precise context.

<br>

Installer for **[Graphify](https://graphify.com)** — the open-source code knowledge graph ([GitHub](https://github.com/Graphify-Labs/graphify) · [docs](https://docs.graphify.com)).

[![npm](https://img.shields.io/badge/npx-graphify--setup-cb3837?logo=npm)](https://www.npmjs.com/package/graphify-setup)
[![node](https://img.shields.io/badge/node-%E2%89%A518-339933?logo=node.js&logoColor=white)](https://nodejs.org)
![Cursor](https://img.shields.io/badge/Cursor-compatible-000000?logo=cursor&logoColor=white)
![Claude Code](https://img.shields.io/badge/Claude%20Code-compatible-000000?logo=claudecode&logoColor=D97757)

<br>

```bash
npx graphify-setup
```

</div>

<br>

## Get started

1. Open a terminal at the project root.
2. Run `npx graphify-setup`.
3. Choose your editor, review the change plan, and confirm installation.

**Requirements:** Node 18+ and git. Remaining dependencies are installed automatically.

<br>

## What the setup does

After you confirm (or pass `--yes`), the following changes are applied:

**Dependencies** — Installs [`uv`](https://docs.astral.sh/uv/) and the [Graphify CLI](https://github.com/Graphify-Labs/graphify) (`graphify`, PyPI package [`graphifyy`](https://pypi.org/project/graphifyy/)) only if they are not already on your PATH.

<br>

**In the repository**

- **Git:** configures `post-commit` and `post-checkout` hooks plus `tools/scripts/graphify-hook.cjs`. After each commit or branch switch, the graph updates incrementally in the background. Works alongside husky and existing hooks; it does not replace them.
- **`.gitignore`:** adds `graphify-out/` so graph artifacts stay out of version control.
- **Initial extraction:** creates `graphify-out/graph.json`. Large repositories may take several minutes. Use `--skip-extract` to defer this step.

<br>

**In the selected editor** — Adds rules so the assistant runs `graphify query` before exploring code, and grants execution permissions without manual approval:

| Editor | Files |
| --- | --- |
| ![Cursor](https://img.shields.io/badge/Cursor-000000?logo=cursor&logoColor=white) | `.cursor/rules/graphify.mdc`, `.cursor/permissions.json` |
| ![Claude Code](https://img.shields.io/badge/Claude%20Code-000000?logo=claudecode&logoColor=D97757) | `CLAUDE.md` (created if missing), `.claude/settings.json` |

If the project has `AGENTS.md`, the same documentation is added there.

<br>

**`/graphify-setup` skill** — Installed in the user profile (`~/.cursor` or `~/.claude`), not in the repo. Run this same setup on other projects from the assistant.

> [!NOTE]
> File changes are wrapped in `graphify:start` and `graphify:end` markers. You can run the command again without duplicating content; `--uninstall` removes only what graphify-setup added.

<br>

## What you get

<table>
<tr>
<td width="33%" valign="top" align="center">

<img src="https://img.shields.io/badge/Git-F05032?logo=git&logoColor=white" alt="Git" height="22" />

**Up-to-date graph**

Automatic sync on every commit and branch switch, in the background, without blocking git.

</td>
<td width="33%" valign="top" align="center">

<img src="https://img.shields.io/badge/Cursor-000000?logo=cursor&logoColor=white" alt="Cursor" height="22" />
<img src="https://img.shields.io/badge/Claude%20Code-000000?logo=claudecode&logoColor=D97757" alt="Claude Code" height="22" />

**Context for the assistant**

Cursor and Claude Code query the graph before exploring code, with execution permissions already configured.

</td>
<td width="33%" valign="top" align="center">

<img src="https://img.shields.io/badge/Git_hooks-F05032?logo=git&logoColor=white" alt="Git hooks" height="22" />

**Non-invasive integration**

Respects existing hooks and configuration. Idempotent re-runs via `graphify:start` / `graphify:end` markers.

</td>
</tr>
</table>

<br>

## How it works

<p align="center">
  <img src="assets/how-it-works.svg" alt="Git hooks update the code graph; the assistant runs graphify query and gets structured context" width="760">
</p>

To answer a question about the code, the assistant queries the graph:

```bash
graphify query "how are user permissions loaded"
```

<br>

## Options

| Option | Effect |
| --- | --- |
| `--target cursor\|claude\|both` | Target editor without prompting |
| `--dry-run` | Show the change plan without writing files |
| `--yes`, `-y` | Apply changes without confirmation |
| `--skip-extract` | Skip the initial graph extraction |
| `--uninstall` | Revert changes introduced by graphify-setup |

> [!TIP]
> After the first install, invoke **`/graphify-setup`** on any other project from the assistant.

<br>

## FAQ

<details>
<summary><b><code>graphify</code> not found after install</b></summary>
<br>

Open a new terminal session so PATH is refreshed.

</details>

<details>
<summary><b>Where is the graph rebuild log?</b></summary>
<br>

`~/.cache/graphify-rebuild.log`

</details>

<details>
<summary><b>Commit without updating the graph</b></summary>
<br>

```bash
GRAPHIFY_SKIP_HOOK=1 git commit -m "..."
```

</details>
<br>

<div align="center">
<sub>MIT · <a href="https://graphify.com">graphify.com</a> · <a href="https://github.com/Graphify-Labs/graphify">Graphify-Labs/graphify</a></sub>
</div>