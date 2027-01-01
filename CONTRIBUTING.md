# Contributing to RealTalk AI

Thanks for your interest in improving RealTalk AI. Contributions of every size are welcome - bug reports, documentation fixes, and focused pull requests.

## Ways to contribute
- Report bugs and request features through [Issues](https://github.com/rushbytelabs/realtalk-ai/issues).
- Improve documentation or fix a bug with a pull request.
- Report security issues privately - see [SECURITY.md](SECURITY.md).

## Development setup

Requires Node.js 22 LTS or newer (built and tested on Node 24), npm, and a reachable PostgreSQL for the web build (`DATABASE_URL` in `.env`, see `.env.example`). Building the installer also needs Inno Setup 6 (`ISCC.exe`).

```bash
npm install
node node_modules/electron/install.js   # once: .npmrc disables install scripts, so fetch the Electron binary by hand
```

Copy `.env.example` to `.env` and set `DATABASE_URL`, then run `npm run db:push` to create the tables.

| Script | Command |
| --- | --- |
| `npm run dev` | `next dev` |
| `npm run build` | `next build` |
| `npm run start` | `next start` |
| `npm run lint` | `eslint .` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run typecheck:node` | `tsc --noEmit -p tsconfig.node.json --composite false` |
| `npm run typecheck:web` | `tsc --noEmit -p tsconfig.web.json --composite false` |
| `npm run db:push` | `drizzle-kit push --force` |
| `npm run build:server` | `next build && node scripts/prepare-standalone.mjs` |
| `npm run electron:dev` | `electron-vite dev` |
| `npm run electron:start` | `electron-vite preview` |
| `npm run electron:build` | `npm run typecheck:node && npm run typecheck:web && electron-vite build` |
| `npm run electron:build:win` | `npm run electron:build && electron-builder --win dir` |
| `npm run package:win` | `npm run build:server && npm run electron:build:win` |

## Workflow
1. Fork the repository and create a branch from `main`: `git checkout -b feat/short-description`
2. Make one focused change.
3. Verify locally: `npm run lint`, `npm run typecheck`, `npm run typecheck:node`, `npm run typecheck:web` and `npm run build` - plus `npm run package:win` when you touched the Electron shell or installer. Exercise the changed flow in the app or with a browser test (this repo has no unit-test suite yet; a PR that adds one is welcome).
4. Update documentation and add an entry under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md) when behavior changes.
5. Commit with clear conventional messages: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.
6. Open a pull request describing what changed and how it was verified.

## Pull request checklist
- [ ] Lint, typechecks and build pass locally (or the PR explains why they could not be run).
- [ ] The changed flow was exercised manually or with a test; new behavior that can be checked automatically comes with a check where practical.
- [ ] README or other docs are updated when user-facing behavior changed.
- [ ] `CHANGELOG.md` has an `[Unreleased]` entry for user-visible changes.
- [ ] Screenshots are attached for UI changes.
- [ ] No secrets, credentials, or personal data in code, logs, or fixtures.

## Code style
- Follow the existing conventions in the codebase and the rules in `.editorconfig`.
- Keep changes small and reviewable; avoid unrelated refactors.

## Review process
A maintainer reviews every pull request for correctness, security, tests, and maintainability. Feedback is given constructively and respectfully - see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License
By contributing, you agree that your contributions are licensed under the same license as this project - see [LICENSE](LICENSE).
