---
name: graphify-setup
description: Set up Graphify (https://graphify.com, https://github.com/Graphify-Labs/graphify) in the current repo with npx graphify-setup. Git hooks reindex on every commit and branch switch, AI rules for Cursor and/or Claude Code, permissions, and initial extraction. Use when the user asks to "set up graphify", "install graphify", "build the graph", or invokes "/graphify-setup".
---

# graphify-setup

1. Ask which editor (Cursor, Claude Code, or both) using your question tool. Do not assume.
2. Preview changes and show the summary:

   ```bash
   npx -y graphify-setup@latest --target <cursor|claude|both> --dry-run
   ```

3. If they confirm, apply:

   ```bash
   npx -y graphify-setup@latest --target <cursor|claude|both> --yes
   ```

   The first graph extraction can take minutes on large repos. To defer it, add `--skip-extract`.

4. Verify with `graphify query "project structure"` and summarize in one line what was installed and what was skipped.

## Troubleshooting

- `graphify` not found after install: the user should open a new terminal (PATH includes `~/.local/bin`).
- Background reindex log: `~/.cache/graphify-rebuild.log`.
- Uninstall: `npx -y graphify-setup@latest --uninstall --yes`.