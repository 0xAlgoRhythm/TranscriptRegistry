# Contributing

Thanks for helping improve BTCVS. This repository backs a published evaluation, so changes to the contracts are
handled with extra care (see below).

## Setup

Requirements: [Foundry](https://book.getfoundry.sh/) (CI uses v1.7.1), Node.js 22, pnpm 10, PostgreSQL 16+.

```bash
git clone --recurse-submodules https://github.com/0xAlgoRhythm/TranscriptRegistry.git
cd TranscriptRegistry
forge build
(cd backend && pnpm install)
(cd frontend && pnpm install)
(cd mcp && npm ci)
```

Each package has an `.env.example` listing every variable it reads. Copy it (`backend/.env`, `frontend/.env.local`,
`mcp/.env`) and never commit real values.

## Checks (all run in CI on every pull request)

```bash
forge fmt --check && forge build --sizes && forge test        # contracts
forge coverage --report summary
slither .                                                      # uses slither.config.json
(cd backend && pnpm run typecheck && pnpm test)                # backend
(cd frontend && npx tsc --noEmit && pnpm run lint && pnpm run build)
(cd mcp && npx tsc --noEmit)
```

The backend end-to-end test needs Anvil and an empty PostgreSQL database with the migrations applied:

```bash
for f in backend/drizzle/0*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
cd backend && npx tsc --outDir .e2e-dist && BACKEND_DIST=$PWD/.e2e-dist node test/e2e.mjs
```

## Contract changes

The gas figures and test results in `analysis/` were measured on the current contracts. Do not change contract
behaviour, storage layout (ERC-7201 namespaces), public function signatures or events without discussing it in an
issue first. If you change anything in `src/`:

1. run `forge test` and `forge coverage`;
2. re-run the gas benchmark (`README.md`, "Reproducing the evaluation") and report what moved;
3. regenerate the frontend ABIs with `python3 scripts/gen-frontend-abis.py`.

Solidity stays at 0.8.24 and the OpenZeppelin versions stay pinned unless a change is agreed.

## Style

- Formatting follows `.editorconfig`; Solidity uses `forge fmt`; TypeScript follows `.prettierrc.json`
  (no semicolons, double quotes). Format the files you touch; do not reformat unrelated files in the same change.
- Commit messages use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`,
  `test:`, `ci:`, `chore:`, `refactor:`, `style:`). Keep commits small and focused.
- Never commit secrets, `.env` files, build output (`out/`, `cache/`, `dist/`, `.next/`) or `node_modules/`.

## Reporting security issues

Do not open public issues for vulnerabilities; follow [`SECURITY.md`](SECURITY.md).
