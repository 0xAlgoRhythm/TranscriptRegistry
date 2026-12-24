# BTCVS — Blockchain Transcript and Credential Verification System (v2)

BTCVS lets a university register a fingerprint of each transcript it issues on a public blockchain. Anyone who
holds the PDF can then check, in their own browser, that it is authentic and has not been revoked or replaced,
without contacting the university and without trusting the BTCVS server. Students decide who sees the full
details of their transcript.

Version 2 is a security and privacy rework of the version described in the authors' 2026 undergraduate thesis
(University of Education, Winneba). The changes are listed in `CHANGELOG.md`; the design in
`docs/ARCHITECTURE.md`; the threat model in `docs/SECURITY.md`.

## Versions

| Version | Git tag | Status | Network | Description |
| --- | --- | --- | --- | --- |
| **v2** | [`v2.0.0`](https://github.com/0xAlgoRhythm/TranscriptRegistry/releases/tag/v2.0.0) | current (`main`) | Ethereum Sepolia, factory [`0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9`](https://sepolia.etherscan.io/address/0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9) | Privacy and trust rework described in the manuscript |
| **v1** | [`v1.0.0`](https://github.com/0xAlgoRhythm/TranscriptRegistry/releases/tag/v1.0.0) | archived | Ethereum Sepolia | Original system from the 2026 thesis (source commit `e7e1ebf`) |

Archived on Zenodo. Cite all versions with [10.5281/zenodo.25551513](https://doi.org/10.5281/zenodo.25551513),
v2.0.0 with [10.5281/zenodo.25551538](https://doi.org/10.5281/zenodo.25551538), and v1.0.0 with
[10.5281/zenodo.25551514](https://doi.org/10.5281/zenodo.25551514).

To browse or build v1: `git checkout v1.0.0 && git submodule update --init --recursive`. v1 documents are kept in
`docs/archive/v1/`. Raw output of every test, coverage run, static analysis and gas measurement for both
versions is in [`docs/evidence/`](docs/evidence/README.md). [`docs/REPORT.md`](docs/REPORT.md) summarises
everything in one place: versions and DOIs, test results, gas, security, the Sepolia deployment, the pull requests
and the open items.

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

Requirements: Foundry (CI uses v1.7.1), Node.js 22.12 or later, pnpm 10, PostgreSQL 16+.

```bash
git submodule update --init --recursive
forge build && forge test                     # 56 tests
anvil &                                        # local chain
PRIVATE_KEY=<anvil key> PILOT_REGISTRAR=<addr> \
  forge script script/DeployBeacon.s.sol:DeployBeacon --rpc-url http://127.0.0.1:8545 --broadcast

cd backend && cp .env.example .env            # fill in; CHAIN_ID=31337 and AUTH_DEV_MODE=true for local work
pnpm install && npx drizzle-kit migrate && pnpm run build && pnpm start
cd ../frontend && cp .env.example .env.local && pnpm install && pnpm dev
```

Every variable each package reads is listed, with a comment, in `backend/.env.example`, `frontend/.env.example` and
`mcp/.env.example`. With `NODE_ENV=production` the backend refuses to start on an unsafe configuration (missing
keys, dev-mode auth, non-https CORS origins).

## Tests

```bash
forge fmt --check && forge build --sizes && forge test         # 56 contract tests (unit, fuzz, invariant)
slither .                                                       # settings in slither.config.json
(cd backend && pnpm run typecheck && pnpm test)                 # backend type-check and unit tests
(cd frontend && npx tsc --noEmit && pnpm run lint && pnpm run build)
(cd mcp && npx tsc --noEmit)
```

The 40-check end-to-end test (contracts on Anvil, real API and indexer, PostgreSQL) is described under
"Reproducing the evaluation". CI (`.github/workflows/ci.yml`) runs all of the above on every pull request.

## Deploy to Base Sepolia

```bash
export PRIVATE_KEY=0x... FACTORY_OWNER=0x<multisig> PILOT_REGISTRAR=0x... PILOT_UNI_ADMIN=0x...
forge script script/DeployBeacon.s.sol:DeployBeacon --rpc-url base_sepolia --broadcast --verify
python3 scripts/gen-frontend-abis.py           # keep frontend ABIs in sync with src/
```

Pilot registries are named "Institution A/B/C (pilot)". Do not name a real university without its agreement.

Then deploy the services (any Node 22 host; the current setup uses Render for the API and MCP server and Vercel
for the frontend):

1. **Database:** create an empty PostgreSQL database and apply `backend/drizzle/0000…0004*.sql` in order
   (or `npx drizzle-kit migrate`).
2. **Backend:** set the variables from `backend/.env.example` (`FACTORY_ADDRESS` and `START_BLOCK` from the deploy
   output, fresh `METADATA_MASTER_KEY` and `OTP_PEPPER` from `openssl rand -hex 32`), then
   `pnpm install --frozen-lockfile && pnpm run build && pnpm start`. It refuses to start on an unsafe production
   configuration. Back up `METADATA_MASTER_KEY`: without it, pinned metadata cannot be decrypted.
3. **Frontend:** set the variables from `frontend/.env.example` (same Privy app and factory address), then
   `pnpm install --frozen-lockfile && pnpm run build`.
4. **MCP server (optional):** `render.yaml`; it needs only `DATABASE_URL` (use a read-only database user).

> The v1 contracts were deployed on **Ethereum Sepolia** (chain 11155111), factory
> `0x3828Ddf3dC3bdB4f9F838e498e4B5536bb74230e` (source verified on Sourcify, exact match). v2 uses a new storage
> layout and must be deployed fresh; it is not an upgrade of those contracts.

### Deploy and verify v2 next to v1 (Ethereum Sepolia)

**Use Foundry 1.10.1 or later for live deployments.** Sepolia's current gas schedule makes contract creation about
7 times more expensive than Foundry 1.7.1 simulates. For example, the implementation creation costs 12,876,829 gas
on Sepolia, while 1.7.1 estimates 1,820,987, so 1.7.1's gas limits make the deployment run out of gas. CI and
`docs/evidence/` stay on 1.7.1, because that version produced the published local measurements.

Deploy from a clean checkout of `main`, whose contract sources are identical to the `v2.0.0` release. Its deploy
script supports a keystore signer. Keep the deployer key in a Foundry keystore, not a plain `.env` file. Foundry
loads `.env` from the working directory, so run these commands where there is none:

```bash
git checkout main && git submodule update --init --recursive
git diff --exit-code v2.0.0 -- src lib foundry.toml       # must print nothing: same contracts as the release
forge --version                                           # 1.10.1 or later
# Optional: confirm this Foundry builds the release code (only metadata digests may differ from the 1.7.1 build)
~/.foundry/v171/forge inspect UniversityFactoryBeacon bytecode > /tmp/ref.hex
forge inspect UniversityFactoryBeacon bytecode > /tmp/dep.hex
python scripts/compare-bytecode.py /tmp/ref.hex /tmp/dep.hex   # exit 0 = release code
cast wallet import btcvs-deployer --interactive          # paste the key once; stored encrypted
export PILOT_REGISTRAR=0x<registrar wallet>               # optional: creates three "Institution A/B/C (pilot)" registries
forge script script/DeployBeacon.s.sol:DeployBeacon --rpc-url https://ethereum-sepolia-rpc.publicnode.com \
  --sender 0x<deployer address>                           # dry run first: sends nothing
forge script script/DeployBeacon.s.sol:DeployBeacon \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com \
  --account btcvs-deployer --sender 0x<deployer address> \
  --broadcast --slow --verify --verifier sourcify
```

`scripts/compare-bytecode.py` exits 0 when two bytecodes differ only inside Solidity metadata digests. Its tests
run with `pip install -r scripts/requirements-dev.txt && python -m pytest scripts/test`.

**Current v2 deployment (Ethereum Sepolia, 24 December 2026):**

- implementation `0x3b74D07ABF5A11EeC918CC06FF218119b29d28A6`
- factory `0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9`
- beacon `0x199091Fa9B9A933fF7b35D8714AF90683b75A872`
- pilot registries `0xb24c29033B1033ef4892193D43AabAe8c64bee8b`, `0x7cf774b6D1eE009A6246E717b1b2E750Ee421Be6` and
  `0xE6CAd37Ee4316ddbbA914523161eB7fc905EAE1e`

All six are verified on Sourcify. The transactions and on-chain checks are in `docs/evidence/README.md`
("v2 on-chain deployment"). For the frontend and backend, set `FACTORY_ADDRESS` /
`NEXT_PUBLIC_REGISTRY_FACTORY_ADDRESS` to the factory, `CHAIN_ID` / `NEXT_PUBLIC_CHAIN_ID=11155111`, and
`START_BLOCK=12402839`.

After a new deployment, the script prints the implementation, factory and beacon addresses; record them in
`docs/evidence/README.md`. Then confirm each one is verified:
`curl https://sourcify.dev/server/v2/contract/11155111/<address>` should return `"match": "exact_match"`.
Proxies (`BeaconProxy`) are verified the same way with `forge verify-contract`.

## Reproducing the evaluation

```bash
forge test && forge coverage --ir-minimum                       # analysis/forge_test_summary.txt
anvil & forge script script/Benchmark.s.sol:Benchmark --rpc-url http://127.0.0.1:8545 --broadcast --slow \
  --private-key <anvil key 0>                                   # --slow: one transaction per block, as published
python3 analysis/gas_summary.py broadcast/Benchmark.s.sol/31337/run-latest.json \
  analysis/raw/benchmark_v1_receipts.json analysis/raw/benchmark_v1_lifecycle.txt analysis/gas_results.csv
slither . --filter-paths "lib/|test/|script/"                    # 0 findings
cd backend && npx tsc --outDir .e2e-dist && DATABASE_URL=<empty db> BACKEND_DIST=$PWD/.e2e-dist node test/e2e.mjs
```

## Contributing, security and citation

- [`CONTRIBUTING.md`](CONTRIBUTING.md): setup, checks, and the rules for changing contracts.
- [`SECURITY.md`](SECURITY.md): how to report a vulnerability. Threat model: [`docs/SECURITY.md`](docs/SECURITY.md).
- [`CITATION.cff`](CITATION.cff): how to cite this software.

## Status

Research prototype. No external audit. See `docs/SECURITY.md` before any production use.

## License

MIT, see [`LICENSE`](LICENSE).
