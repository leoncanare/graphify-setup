## Graphify (required)

This project has a code knowledge graph in `graphify-out/`. Git hooks refresh it on every commit and branch switch.

Before ANY code exploration (grep, read, glob, architecture review), run graphify first:

```bash
graphify query "<question>"   # conceptual questions
graphify path "<A>" "<B>"     # relationship between symbols
graphify explain "<concept>"  # overview of an area
graphify affected "<file>"    # impact before editing
```

This applies to every subagent: include this rule in the prompt when they explore code.

Read files directly only when graphify has already oriented you and you need specific lines, or when `graphify-out/graph.json` does not exist (run `npx graphify-setup` to create it).