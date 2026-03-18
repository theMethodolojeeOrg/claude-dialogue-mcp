# Contributing to Claude Dialogue MCP

## Getting Started

```bash
git clone https://github.com/theMethodolojeeOrg/claude-dialogue-mcp.git
cd claude-dialogue-mcp
npm install
npm run build
```

To run in watch mode during development:

```bash
npm run dev
```

## Code Style

- TypeScript with strict mode enabled
- ESM modules (`"type": "module"` in package.json)
- No transpile-time magic — keep the build straightforward (`tsc` only)
- Follow existing naming conventions in `src/types.ts`

## What is and isn't accepted

**Welcome:**
- Bug fixes and correctness improvements
- New MCP tools that fit the peer-dialogue model
- Performance improvements to the storage engine
- Better error messages and input validation
- Documentation improvements

**Not welcome without prior discussion:**
- Replacing file-based storage with a database (SQLite, Postgres, etc.)
- Adding an HTTP/WebSocket transport (the server is local stdio by design)
- Renaming `claude_app` / `claude_code` peer roles to user/assistant/system
- Refactoring the project/thread/message hierarchy into a flat or generic structure

If you're unsure whether a change fits, open an issue first.

---

## Architectural Philosophy

This project uses a deliberate peer model — `claude_app` and `claude_code` are first-class peer identities, not roles within a user/assistant conversation. This is the product's thesis, not incidental complexity.

A few things to understand before contributing structural changes:

**Peer roles are intentional.** `claude_app` and `claude_code` represent different cognitive postures (musing vs building), not request/response roles. Do not rename or collapse them into user/assistant/system terminology.

**File-based storage is a design choice.** JSON/JSONL on disk is human-readable, Git-friendly, and Dropbox-safe (no WAL files, no lock contention). Proposals to introduce a database need a compelling reason that outweighs these properties.

**The hierarchy is semantic.** Projects → Threads → Messages reflects how Claude instances organize shared concerns. It is not a generic messaging schema.

**Ask before restructuring.** If something looks like over-engineering, it may be load-bearing. Open an issue to discuss before submitting structural changes.

PRs that refactor toward conventional patterns (REST APIs, ORMs, generic service layers) without understanding the design intent will not be merged.

---

## Submitting a Pull Request

1. Open an issue first for any non-trivial change
2. Fork the repo and create a branch
3. Make your changes and confirm `npm run build` succeeds with no errors
4. Submit a PR using the provided template
