# BTCVS — Blockchain Transcript and Credential Verification System (v2)

BTCVS lets a university register a fingerprint of each transcript it issues on a public blockchain. Anyone who
holds the PDF can then check, in their own browser, that it is authentic and has not been revoked or replaced,
without contacting the university and without trusting the BTCVS server. Students decide who sees the full
details of their transcript.

Version 2 is a security and privacy rework of the version described in the authors' 2026 undergraduate thesis
(University of Education, Winneba). The changes are listed in `CHANGELOG.md`; the design in
`docs/ARCHITECTURE.md`; the threat model in `docs/SECURITY.md`.

## What is on-chain

Nothing personal. Per transcript: a status, an issue time, a salted commitment to the holder's wallet, and the hash of
the IPFS identifier of the **encrypted** metadata. The record id is `keccak256(registry, sha256(pdf))`, so the PDF
itself is the lookup key.

## Repository

| Path | Contents |
| --- | --- |
| `src/` | `TranscriptRegistryUpgradeable.sol` (per-institution registry), `UniversityFactoryBeacon.sol` (deploys registries behind a shared beacon) |
| `test/` | Foundry unit, fuzz and invariant tests (56) |
| `script/` | `DeployBeacon.s.sol` (deploy / upgrade), `Benchmark.s.sol` (gas benchmark) |
| `backend/` | Hono API, Drizzle schema and migrations, event indexer, `test/e2e.mjs` |
| `frontend/` | Next.js app (registrar, student, verifier, admin) |
| `analysis/` | Gas benchmark results and raw receipts (v1 vs v2), end-to-end results, test summaries |
| `mcp/` | Model Context Protocol server exposing aggregate, non-personal data only |

## Quick start (local)

Requirements: Foundry, Node.js 20+, pnpm, PostgreSQL.

```bash
git submodule update --init
forge build && forge test                     # 56 tests
anvil &                                        # local chain
PRIVATE_KEY=<anvil key> PILOT_REGISTRAR=<addr> \
  forge script script/DeployBeacon.s.sol:DeployBeacon --rpc-url http://127.0.0.1:8545 --broadcast

cd backend && cp .env.example .env            # fill in; CHAIN_ID=31337 and AUTH_DEV_MODE=true for local work
pnpm install && npx drizzle-kit migrate && npx tsx index.ts
cd ../frontend && cp .env.example .env.local && pnpm install && pnpm dev
```

## Deploy to Base Sepolia

```bash
export PRIVATE_KEY=0x... FACTORY_OWNER=0x<multisig> PILOT_REGISTRAR=0x... PILOT_UNI_ADMIN=0x...
forge script script/DeployBeacon.s.sol:DeployBeacon --rpc-url base_sepolia --broadcast --verify
python3 scripts/gen-frontend-abis.py           # keep frontend ABIs in sync with src/
```

Pilot registries are named "Institution A/B/C (pilot)". Do not name a real university without its agreement.

> The v1 contracts were deployed on **Ethereum Sepolia** (chain 11155111), factory
> `0x3828Ddf3dC3bdB4f9F838e498e4B5536bb74230e`. v2 uses a new storage layout and must be deployed fresh; it is not
> an upgrade of those contracts.

## Reproducing the evaluation

```bash
forge test && forge coverage --ir-minimum                       # analysis/forge_test_summary.txt
anvil & forge script script/Benchmark.s.sol:Benchmark --rpc-url http://127.0.0.1:8545 --broadcast \
  --private-key <anvil key 0>
python3 analysis/gas_summary.py broadcast/Benchmark.s.sol/31337/run-latest.json \
  analysis/raw/benchmark_v1_receipts.json analysis/raw/benchmark_v1_lifecycle.txt analysis/gas_results.csv
slither . --filter-paths "lib/|test/|script/"                    # 0 findings
cd backend && npx tsc --outDir .e2e-dist && DATABASE_URL=<empty db> BACKEND_DIST=$PWD/.e2e-dist node test/e2e.mjs
```

## Status

Research prototype. No external audit. See `docs/SECURITY.md` before any production use.

## License

MIT
