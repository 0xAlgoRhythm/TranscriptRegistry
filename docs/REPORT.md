# BTCVS v1 and v2: project report

This report covers the work of 22–24 December 2026, which applied the v2 rework, made the repository ready for
review, produced and recorded the test evidence, released v1 and v2 on GitHub and Zenodo, and deployed v2 to
Ethereum Sepolia. Every number below comes from a command that was run. The raw output is in
[`docs/evidence/`](evidence/README.md), and `docs/evidence/SHA256SUMS` lists a checksum for each file there.

Authors: John Okyere, Henry Kwame Tutu Darko, Ephrem Kwaw Aidoo. License: MIT.

## 1. Versions, releases and DOIs

| | v1 (original system) | v2 (privacy and trust rework) |
| --- | --- | --- |
| Git tag | [`v1.0.0`](https://github.com/0xAlgoRhythm/TranscriptRegistry/releases/tag/v1.0.0) at `e7e1ebf` | [`v2.0.0`](https://github.com/0xAlgoRhythm/TranscriptRegistry/releases/tag/v2.0.0) at `fd024f2` |
| Zenodo DOI | [10.5281/zenodo.25551514](https://doi.org/10.5281/zenodo.25551514) | [10.5281/zenodo.25551538](https://doi.org/10.5281/zenodo.25551538) |
| All versions (concept DOI) | [10.5281/zenodo.25551513](https://doi.org/10.5281/zenodo.25551513) | same |
| Network | Ethereum Sepolia | Ethereum Sepolia |
| Factory | `0x3828Ddf3dC3bdB4f9F838e498e4B5536bb74230e` | `0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9` |
| Factory owner | `0x2D2aca2010EbC4ADA2a1e58d443Ff686FaC2a5D4` (moved from the exposed key on 23 Dec) | `0x2D2aca2010EbC4ADA2a1e58d443Ff686FaC2a5D4` |
| Source verification | Sourcify exact match (factory) | Sourcify: 5 exact matches, beacon partial match (section 6) |

To check out v1, run `git checkout v1.0.0 && git submodule update --init --recursive`. v1 documents are archived
in `docs/archive/v1/`.

The v2 contract sources (`src/`, `lib/` pins, `foundry.toml`) have been identical from the baseline commit
`71cfadd` through `main` at `200ca20`. The baseline matches the delivered `BTCVS-v2-code.zip`: 251 files compared,
with no differences.

## 2. What v2 changes

- **Contracts.**
  - Record IDs are bound to the document: `keccak256(registry, SHA-256(pdf))`.
  - Salted holder commitments, revocation, supersession and Merkle batch anchoring; ERC-7201 storage.
  - Beacon factory with `Ownable2Step`.
  - Verification is a free `view` call. In v1 it was a 67,574-gas transaction.
- **Backend.**
  - Identity comes from verified Privy identity tokens, with an explicit access policy on every route.
  - IPFS metadata is AES-256-GCM encrypted.
  - Every verification re-reads the chain and fails closed.
  - Hardened OTPs, revocable share links and a v2 event indexer.
- **Frontend.** Moved to the v2 ABI, with an in-browser document check against the chain.

The full list is in [`CHANGELOG.md`](../CHANGELOG.md); the design is in [`ARCHITECTURE.md`](ARCHITECTURE.md), and
the threat model in [`SECURITY.md`](SECURITY.md).

## 3. Test results

All runs used Foundry 1.7.1, the version pinned in CI, with solc 0.8.24, 200 optimizer runs and EVM `cancun`.

| Check | v1 (`e7e1ebf`) | v2 | Evidence file |
| --- | --- | --- | --- |
| Contract tests (`forge test`) | 131 passed, 0 failed | **56 passed, 0 failed** (unit, fuzz, invariant) | `v1/forge-test.txt`, `v2/forge-test-56.txt` |
| System checks (Anvil + API + indexer + PostgreSQL 16) | not in v1 | **40 / 40 passed** | `v2/e2e-40-checks.txt`, `v2/e2e-results-this-run.json` |
| Line coverage `--ir-minimum`, registry / factory | 97.33% / 98.46% | 93.88% / 100.00% | `*/forge-coverage-ir-minimum.txt` |
| Line coverage, CI command, registry / factory | not run | 100.00% / 100.00% | `v2/forge-coverage-ci.txt` |
| Slither (`src/`) | 10 findings (7 low, 1 informational, 2 optimisation) | **0 findings** (34 contracts, 100 detectors) | `*/slither.txt`, `*/slither.json` |
| Backend type-check, unit tests | | pass, 5 / 5 | CI |
| Frontend type-check, lint, production build | | pass, 0 lint errors, build succeeds | CI |
| MCP server build | | pass | CI |

The v1 suite is larger because v1 contained four contracts (two of them legacy, non-upgradeable) plus `Counter`. The
two counts measure different code and should not be compared directly. The 56 tests and the 40 system checks are
listed one by one in [`evidence/README.md`](evidence/README.md).

## 4. Transaction cost experiment

The published figures are in `analysis/gas_results.csv` and were measured on a local EVM. The benchmark was re-run
independently with `forge script script/Benchmark.s.sol --broadcast --slow` on Anvil.

| Operation | v1 gas | v2 gas (published) | v2 gas (re-run) |
| --- | --- | --- | --- |
| Register one transcript (median of 19) | 268,403 | 112,204 | 112,204 |
| Institution registry deployment | 429,842 | 367,404 | 367,404 |
| Verify a transcript | 67,574 (a transaction) | 0 (free read) | 0 |
| Register 100 transcripts in one tx (per record) | n/a | 73,833 | 73,833 |
| Anchor one Merkle root (any batch size) | n/a | 66,936 | 66,936 |
| Factory deployment | 3,480,463 (includes the implementation) | 1,500,291 | 1,500,267 |

22 of the 23 rows reproduce exactly. The factory row is 24 gas lower because its creation code embeds three Solidity
metadata digests that depend on the build environment. All 96 differing bytes lie inside those digests. Zero
calldata bytes cost 12 gas less than non-zero bytes, and the re-run's digests contain two more of them. The
executable code is identical. Use `--slow` to reproduce: without it, Anvil packs the transactions into one block.

**On Sepolia, creation costs more.** The network's current gas schedule prices contract creation about 7 times
higher than the local EVM does. The implementation creation cost 12,774,279 gas on Sepolia, against 1,820,987
locally. The published local figures are unaffected (section 6).

## 5. Security and dependencies

| Area | Before | After | Change |
| --- | --- | --- | --- |
| Backend audit | 5 high (`ws`, `nodemailer`) | 0 high/critical (1 moderate, 2 low; build tools) | viem 2.58.10; nodemailer 8 → 10.6.11 (#16) |
| Frontend audit | 6 critical, 78 high | **0 at every severity** | Next.js 16.1.6 → 16.5.3; in-range updates; `pnpm` overrides bounded to one major (#16, #18) |
| MCP audit | advisories fixed by `npm audit fix` | 0 high/critical (1 low) | `npm audit fix`, in-range updates (#15) |
| Secret scan of tracked files | | no keys, JWTs or tokens | `.claude/`, zip and patch ignored; no `.env` tracked |
| Server logs | emails and names logged | no personal data | #15 |
| Admin identities in frontend | hardcoded emails and a wallet | `NEXT_PUBLIC_ADMIN_EMAILS` / `NEXT_PUBLIC_ADMIN_WALLETS` | #16 |
| Production config | | the backend refuses to start on an unsafe configuration | #15 |

In the frontend, zod 3 has no patched release, so the override moves dependents to zod 4. The only one that runs in
the browser, `@reown/appkit-wallet`, was checked: all 81 of its zod schemas load and validate under zod 4.6.7.

Deferred major upgrades (backend): dotenv 17 → 18, @types/node 25 → 26, typescript 6 → 7.

## 6. v2 deployment on Ethereum Sepolia

Deployed on 24 December 2026, chain 11155111. The deployment ran from `main` at `9a0692e`, whose contracts are
identical to `v2.0.0`, with Foundry 1.10.1, and was signed by an encrypted keystore wallet.

| Contract | Address | Sourcify |
| --- | --- | --- |
| Implementation | `0x3b74D07ABF5A11EeC918CC06FF218119b29d28A6` | exact match |
| Factory | `0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9` | exact match |
| Beacon | `0x199091Fa9B9A933fF7b35D8714AF90683b75A872` | match (partial; see below) |
| Institution A (pilot) | `0xb24c29033B1033ef4892193D43AabAe8c64bee8b` | exact match |
| Institution B (pilot) | `0x7cf774b6D1eE009A6246E717b1b2E750Ee421Be6` | exact match |
| Institution C (pilot) | `0xE6CAd37Ee4316ddbbA914523161eB7fc905EAE1e` | exact match |

All 5 transactions succeeded. They used 28,496,098 gas and cost 0.0000255 ETH; the hashes are in
`evidence/README.md`. 20 of 20 on-chain checks pass (`evidence/v2/sepolia-postcheck.txt`):

- every address has code;
- the factory's owner is the new wallet;
- the factory, beacon and implementation point to each other correctly;
- each registry's ERC-1967 beacon slot holds the beacon;
- every contract is verified on Sourcify.

**Deployment issues and their fixes:**

| Issue | Cause | Fix |
| --- | --- | --- |
| `vm.envUint: PRIVATE_KEY not found` | The deploy script required a raw key and could not sign with a keystore | `DeployBeacon` and `UpgradeBeacon` sign with `--account`/`--sender` when `PRIVATE_KEY` is unset (#19) |
| First transaction ran out of gas (`0xab9722…19b19d`), nothing deployed | Foundry 1.7.1 simulates an older gas schedule: limit 2,367,283 against Sepolia's 12,876,829 | Live deployments use Foundry 1.10.1, with a gas preflight against `eth_estimateGas` before anything is sent (#20) |
| Is the 1.10.1 build the release code? | Different Foundry version | `scripts/compare-bytecode.py`: the registry is byte-identical, and the factory differs only in 96 bytes inside metadata digests. 10 tests, including 3 property tests (#20) |
| Beacon not verified (Sourcify HTTP 429) | Rate limit during the deployment's verification | Verified separately. The result is a partial match: identical bytecode, different metadata digest, because it was compiled on its own. Sourcify does not upgrade an existing partial match |

The bugfix spec is in [`.kiro/specs/sepolia-v2-deploy-gas/`](../.kiro/specs/sepolia-v2-deploy-gas/bugfix.md).

## 7. Pull requests

| PR | Merge commit | Date | Content |
| --- | --- | --- | --- |
| [#15](https://github.com/0xAlgoRhythm/TranscriptRegistry/pull/15) | `40a4a4c` | 22 Dec | v2.0.0 baseline, repo hygiene, CI, config checks, docs, dependency updates |
| [#16](https://github.com/0xAlgoRhythm/TranscriptRegistry/pull/16) | `fd024f2` | 23 Dec | Evidence pack, v1/v2 labelling, nodemailer 10, admin allowlists, `.claude/` untracked |
| [#17](https://github.com/0xAlgoRhythm/TranscriptRegistry/pull/17) | `62b215e` | 23 Dec | Zenodo DOIs in the README, `CITATION.cff` and evidence |
| [#18](https://github.com/0xAlgoRhythm/TranscriptRegistry/pull/18) | `35adb03` | 23 Dec | Frontend audit down to 0 vulnerabilities |
| [#19](https://github.com/0xAlgoRhythm/TranscriptRegistry/pull/19) | `cc690d5` | 23 Dec | Deploy script signs with a keystore |
| [#20](https://github.com/0xAlgoRhythm/TranscriptRegistry/pull/20) | `9a0692e` | 23 Dec | Sepolia gas fix: bytecode guard, Foundry version requirement |
| [#21](https://github.com/0xAlgoRhythm/TranscriptRegistry/pull/21) | `200ca20` | 24 Dec | v2 Sepolia deployment record |

CI runs on every pull request and covers:

- contracts: fmt, build and tests, plus coverage and Slither;
- backend: type-check and unit tests, plus the 40-check end-to-end test against PostgreSQL 16 and Anvil;
- frontend: type-check, lint and build;
- the MCP server build.

Every pull request above passed all checks before merging.

## 8. Reproducing the results

```bash
git checkout v2.0.0 && git submodule update --init --recursive
forge test -vv                                         # 56 passed
forge coverage --report summary --ir-minimum
slither src/ --config-file slither.config.json         # 0 results
anvil &
forge script script/Benchmark.s.sol:Benchmark --rpc-url http://127.0.0.1:8545 --broadcast --slow \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # Anvil's public test key
python3 analysis/gas_summary.py broadcast/Benchmark.s.sol/31337/run-latest.json \
  analysis/raw/benchmark_v1_receipts.json analysis/raw/benchmark_v1_lifecycle.txt /tmp/gas.csv
# 40 system checks: empty PostgreSQL 16 database with backend/drizzle/0*.sql applied
cd backend && pnpm install --frozen-lockfile && npx tsc --outDir .e2e-dist
DATABASE_URL=postgresql://... BACKEND_DIST=$PWD/.e2e-dist node test/e2e.mjs   # 40/40

git checkout v1.0.0 && git submodule update --init --recursive && forge test -vv   # 131 passed
```

To check a file in the evidence folder, run `cd docs/evidence && sha256sum -c SHA256SUMS`.

## 9. Open items

| Item | Who | Note |
| --- | --- | --- |
| Point the deployed app at v2 | maintainer | Render and Vercel: factory `0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9`, chain `11155111`, start block `12402839`. Variable names are in the README |
| Rotate exposed credentials | maintainer | Pinata token in old commits; the database password, Pinata, Gmail and test wallet keys shared on 23 Dec |
| v1 Zenodo record metadata | maintainer | Add the two co-authors and set the license to MIT (v1 has no `CITATION.cff`) |
| Archive this report and the deployment record | maintainer | The `v1.0.0` and `v2.0.0` archives predate them. A `v2.0.1` release would get its own DOI |
| Deferred major upgrades | developers | Backend: dotenv 18, @types/node 26, typescript 7 |
| Older v1 bytecode on Sepolia | note | The deployed v1 factory is 13,048 bytes, while a build of `e7e1ebf` is 7,043. The Sepolia contracts came from an earlier revision; Sourcify holds the exact deployed source |
