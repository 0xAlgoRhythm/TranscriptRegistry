# Test and measurement evidence: BTCVS v1 and v2

This folder holds the raw output of every check reported for BTCVS v1 and v2. Each file is unedited tool output
from the run recorded on 22 December 2026. The commands are listed so anyone can repeat the run.
`SHA256SUMS` lists a checksum for every file here.

| Version | Git tag | Source commit | What it is |
| --- | --- | --- | --- |
| v1 | `v1.0.0` ([10.5281/zenodo.25551514](https://doi.org/10.5281/zenodo.25551514)) | `e7e1ebf` | Original system described in the 2026 thesis (Ethereum Sepolia) |
| v2 | `v2.0.0` ([10.5281/zenodo.25551538](https://doi.org/10.5281/zenodo.25551538)) | `fd024f2` (merge of PRs #15 and #16) | Privacy and trust rework described in the manuscript |

All versions: [10.5281/zenodo.25551513](https://doi.org/10.5281/zenodo.25551513).

Toolchain for both: Foundry `forge 1.7.1` (the version pinned in CI), solc 0.8.24, optimizer on (200 runs),
EVM `cancun`; Node.js 22; PostgreSQL 16; Slither 0.11.3. Library pins are identical in v1 and v2:
forge-std `1801b05`, openzeppelin-contracts `fcbae53`, openzeppelin-contracts-upgradeable `aa677e9`.

## Summary

| Check | v1 (`e7e1ebf`) | v2 |
| --- | --- | --- |
| Contract tests (`forge test`) | 131 passed, 0 failed | **56 passed, 0 failed** (unit, fuzz, invariant) |
| System checks (end-to-end, Anvil + API + indexer + PostgreSQL) | none (did not exist in v1) | **40 / 40 passed** |
| Line coverage, registry (`--ir-minimum`) | 97.33% (`TranscriptRegistryUpgradeable`) | 93.88% (92/98) |
| Line coverage, factory (`--ir-minimum`) | 98.46% (`UniversityFactoryBeacon`) | 100.00% (34/34) |
| Line coverage, registry (CI command, no IR) | not run | 100.00% (98/98) |
| Slither static analysis (`src/`) | 10 findings (0 high, 0 medium, 7 low, 1 informational, 2 optimisation) | **0 findings** (34 contracts, 100 detectors) |
| Gas benchmark (39 transactions, local EVM) | published receipts in `analysis/raw/` | re-run reproduces 22 of 23 rows exactly; see below |
| Dependency audit, backend | n/a | 0 critical, 0 high, 1 moderate, 2 low |
| Dependency audit, MCP server | n/a | 0 critical, 0 high, 0 moderate, 1 low |
| Dependency audit, frontend | n/a | 0 vulnerabilities after the fix in PR #18; 2 critical / 38 high in the v2.0.0 archive (see below) |

The v1 suite is larger because v1 contained four contracts (two of them legacy, non-upgradeable) plus `Counter`.
v2 removed those, so the counts measure different code and should not be compared directly.

## v2 files (`v2/`)

| File | Command | Result |
| --- | --- | --- |
| `toolchain.txt` | `forge --version` | forge 1.7.1 |
| `forge-build-sizes.txt` | `forge build --sizes` | registry 8,052 B runtime, factory 5,499 B |
| `bytecode-hashes.txt` | `forge inspect <C> deployedBytecode`, then SHA-256 | fingerprints of the compiled runtime code |
| `forge-test-56.txt` | `forge test -vv` | 56 passed in 9 suites |
| `forge-gas-report.txt` | `forge test --gas-report` | per-function gas from the test suite |
| `forge-coverage-ir-minimum.txt` | `forge coverage --report summary --ir-minimum` | the command used in the manuscript |
| `forge-coverage-ci.txt` | `forge coverage --report summary` | the command CI runs |
| `slither.txt`, `slither.json` | `slither src/ --config-file slither.config.json` | 0 results |
| `e2e-40-checks.txt` | `node backend/test/e2e.mjs` on an empty database | 40/40 |
| `e2e-results-this-run.json` | report written by the same run | machine-readable list of the 40 checks |
| `benchmark-forge-script.txt` | `forge script script/Benchmark.s.sol:Benchmark --broadcast --slow` on Anvil | 39 transactions, all succeeded |
| `benchmark_v2_receipts_rerun.json` | receipts from that run | raw `gasUsed` per transaction |
| `gas_results_rerun.csv`, `gas_summary_stdout.txt` | `python analysis/gas_summary.py ...` | compare with `analysis/gas_results.csv` |
| `audit-backend.json`, `audit-frontend.json`, `audit-mcp.json` | `pnpm audit --json` / `npm audit --json` | dependency advisories at v2.0.0 |
| `audit-frontend-after-fix.json` | `pnpm audit --json` after PR #18 | 0 vulnerabilities |

### The 56 contract tests

| Suite | Tests |
| --- | --- |
| `RegistryInitTest` | 3 |
| `RegistryIssueTest` | 9 |
| `RegistryLifecycleTest` | 11 |
| `RegistryEdgeTest` | 7 |
| `RegistryMerkleTest` | 6 |
| `RegistryUpgradeTest` | 1 |
| `RegistryFuzzTest` (256 runs each) | 3 |
| `RegistryInvariantTest` (256 runs, depth 15) | 3 |
| `FactoryTest` | 13 |
| **Total** | **56** |

Each test's name, pass status and gas are listed in `v2/forge-test-56.txt`.

### The 40 system checks

The end-to-end test deploys the contracts to a local chain and starts the real API and indexer against an empty
PostgreSQL 16 database. Pinata is replaced by a local mock that records exactly what would have been published to IPFS.

| # | Check | Result |
| --- | --- | --- |
| 1 | contracts deployed to local chain | PASS |
| 2 | indexer mirrored 4 registries from UniversityDeployed events | PASS |
| 3 | public university list exposes no registrar email | PASS |
| 4 | CORS refuses an unknown origin | PASS |
| 5 | CORS allows the configured frontend | PASS |
| 6 | signup without authentication is refused | PASS |
| 7 | student signs up; wallet taken from identity, not body | PASS |
| 8 | approval without authentication is refused | PASS |
| 9 | a non-registrar cannot approve students | PASS |
| 10 | a registrar of another institution cannot approve this student | PASS |
| 11 | the student's own registrar approves | PASS |
| 12 | a registrar cannot list another registrar's students | PASS |
| 13 | student search is scoped to the registrar's institution | PASS |
| 14 | upload without a valid file hash is refused (no random fallback) | PASS |
| 15 | a registrar cannot upload for another institution's registry | PASS |
| 16 | registrar uploads metadata | PASS |
| 17 | pinned content is ciphertext only (no name, ID, GPA) | PASS |
| 18 | pin metadata carries no personal data | PASS |
| 19 | holder commitment differs from the plain wallet hash (unlinkable) | PASS |
| 20 | registrar registers on-chain with the returned commitment | PASS |
| 21 | public verification by record id: VERIFIED from the chain | PASS |
| 22 | verification response contains no email or wallet | PASS |
| 23 | QR reference resolves to the on-chain record | PASS |
| 24 | tampered database row is detected (not reported verified) | PASS |
| 25 | unreachable chain gives CHAIN_UNAVAILABLE, never VERIFIED | PASS |
| 26 | another user cannot read the transcript metadata | PASS |
| 27 | the holder can read their metadata; salt is never returned | PASS |
| 28 | lookup by student ID without consent hides details | PASS |
| 29 | only the holder can create a share link | PASS |
| 30 | holder's share link grants the verifier full details | PASS |
| 31 | authorised verifier receives the transcript content | PASS |
| 32 | revoked share link stops working | PASS |
| 33 | self-bind refuses a caller whose verified email does not match | PASS |
| 34 | self-bind succeeds for the verified owner | PASS |
| 35 | non-registrars cannot request registrar OTPs | PASS |
| 36 | OTP guessing is cut off (attempt limit / rate limit) | PASS |
| 37 | stored OTP value is a 64-hex keyed hash, not the code | PASS |
| 38 | revoked on-chain is reported REVOKED immediately (chain read, not index) | PASS |
| 39 | audit log is admin-only | PASS |
| 40 | platform admin can read the audit log | PASS |

CI runs the same test on every pull request against a `postgres:16` service container. PR #15 passed it.

### Transaction cost experiment

`analysis/gas_results.csv` holds the published figures. The re-run used the same script, the same 39 transactions
and one transaction per block (`--slow`), as the published receipts do. Values are receipt `gasUsed` (full
transaction gas, including the 21,000 base cost and calldata).

| Operation | v1 (gas) | v2 published | v2 re-run |
| --- | --- | --- | --- |
| Implementation deployment | 1,629,271 | 1,820,987 | 1,820,987 |
| Factory deployment | 3,480,463 (incl. implementation) | 1,500,291 | 1,500,267 |
| Institution registry deployment (median of 3) | 429,842 | 367,404 | 367,404 |
| Register one transcript (median of 19) | 268,403 | 112,204 | 112,204 |
| Register 10 transcripts, one tx (per record) | n/a | 775,210 (77,521) | 775,210 (77,521) |
| Register 50 transcripts, one tx (per record) | n/a | 3,711,845 (74,237) | 3,711,845 (74,237) |
| Register 100 transcripts, one tx (per record) | n/a | 7,383,287 (73,833) | 7,383,287 (73,833) |
| Anchor one Merkle root (any batch size) | n/a | 66,936 | 66,936 |
| Revoke / change status | 41,644 | 41,293 | 41,293 |
| Supersede with corrected transcript | n/a | 143,873 | 143,873 |
| Revoke one transcript inside a Merkle batch | n/a | 62,316 | 62,316 |
| Upgrade all registries | 42,693 | 40,412 | 40,412 |
| Verify a transcript | 67,574 (a transaction) | 0 (free `eth_call`) | 0 |

**Why the factory row differs by 24 gas (0.0016%).** The factory's creation code embeds three Solidity metadata
hashes: its own, the beacon's and the proxy's. Each is an IPFS digest of the compiler's metadata JSON, which records
the build environment. Comparing the published deployment transaction with the re-run byte by byte gives the same
length (7,118 bytes) and 96 differing bytes, all 96 inside those three 32-byte digests. The executable code is
identical. The re-run's digests happen to contain two more zero bytes, and a zero calldata byte costs 4 gas
against 16 for a non-zero byte, so 2 × 12 = 24 gas. Every other row matches exactly.

The first `--broadcast` attempt without `--slow` let Anvil put 38 transactions in one block, and the receipts forge
saved for that run were not usable. Use `--slow` to reproduce these figures.

## v1 files (`v1/`)

Produced from a clean checkout of `e7e1ebf` with the same toolchain and library pins.

| File | Command | Result |
| --- | --- | --- |
| `source-commit.txt` | `git rev-parse HEAD` | `e7e1ebf` |
| `forge-build-sizes.txt` | `forge build --sizes` | contract sizes |
| `bytecode-hashes.txt` | `forge inspect <C> deployedBytecode`, then SHA-256 | fingerprints of the compiled runtime code |
| `forge-test.txt` | `forge test -vv` | 131 passed in 5 suites |
| `forge-gas-report.txt` | `forge test --gas-report` | per-function gas |
| `forge-coverage-ir-minimum.txt` | `forge coverage --report summary --ir-minimum` | per-file coverage |
| `slither.txt`, `slither.json` | `slither src/ --filter-paths "lib/\|test/\|script/"` | 10 findings, listed below |

v1 Slither findings: `reentrancy-events` ×4 (low), `reentrancy-benign` ×1 (low), `timestamp` ×2 (low),
`solc-version` ×1 (informational, `^0.8.13` pragma), `immutable-states` ×2 (optimisation). v2 fixed the
pragma (`0.8.24`) and removed or restructured the functions involved. Its one remaining `reentrancy-events` result is
triaged in `slither.db.json` (`upgradeImplementation` emits after a call to the trusted beacon).

The v1 raw gas data used in the comparison is in `analysis/raw/` (`benchmark_v1_receipts.json`,
`benchmark_v1_lifecycle.txt`, `forge_gas_report_v1.txt`, `BenchmarkV1.s.sol.txt`).

### v1 on-chain deployment (Ethereum Sepolia, chain 11155111)

| Contract | Address | Source verification |
| --- | --- | --- |
| UniversityFactoryBeacon | `0x3828Ddf3dC3bdB4f9F838e498e4B5536bb74230e` | Sourcify: exact match |
| Implementation | `0x39F6408AaF6f7Ff533982B4fc62e480004D39dAe` | not on Sourcify |

The deployed v1 bytecode is larger than a build of `e7e1ebf` (factory 13,048 against 7,043 bytes). The Sepolia
contracts were therefore deployed from an earlier revision of the v1 sources, not from `e7e1ebf`. Sourcify holds
the exact source that was deployed.

### v2 on-chain deployment

**Gas on Sepolia differs from the published figures.** The transaction-cost figures above come from a local EVM
with the `cancun` rules (Foundry 1.7.1). Sepolia now uses a gas schedule that prices contract creation much higher.
On 23 December 2026, Sepolia's `eth_estimateGas` returned 12,876,829 for the implementation creation (local:
1,820,987) and about 10.3 million for the factory creation (local: 1,500,291). Foundry 1.10.1's dry run of the
whole deployment came to 37,489,142 gas. A deployment attempt with Foundry 1.7.1 ran out of gas on its first
transaction (`0xab9722332f30e38ef94b18d93aac456c6058e4bf0ca49cab4f9218c10819b19d`, block 12395582) and deployed
nothing. Live deployments therefore use Foundry 1.10.1. Its build of the release contracts was compared byte for
byte with the 1.7.1 build: the registry is identical, and the factory differs only in 96 bytes, all inside its
three metadata digests (`scripts/compare-bytecode.py`). The published local measurements are unaffected.

**Deployed on 24 December 2026** to Ethereum Sepolia (chain 11155111). The deployment ran from `main` at `9a0692e`,
whose `src/`, `lib/` and `foundry.toml` are identical to `v2.0.0`, with Foundry 1.10.1. It was signed by an encrypted
keystore wallet, which owns the v2 factory and, since the same day, the v1 factory as well.

| Contract | Address | Sourcify |
| --- | --- | --- |
| Implementation (`TranscriptRegistryUpgradeable`) | [`0x3b74D07ABF5A11EeC918CC06FF218119b29d28A6`](https://sepolia.etherscan.io/address/0x3b74D07ABF5A11EeC918CC06FF218119b29d28A6) | exact match |
| Factory (`UniversityFactoryBeacon`) | [`0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9`](https://sepolia.etherscan.io/address/0x813C9BDa504C3d8a47036F0eeb2A39b29CfEe4d9) | exact match |
| Beacon (`UpgradeableBeacon`) | [`0x199091Fa9B9A933fF7b35D8714AF90683b75A872`](https://sepolia.etherscan.io/address/0x199091Fa9B9A933fF7b35D8714AF90683b75A872) | match (see note) |
| Registry "Institution A (pilot)" (`BeaconProxy`) | [`0xb24c29033B1033ef4892193D43AabAe8c64bee8b`](https://sepolia.etherscan.io/address/0xb24c29033B1033ef4892193D43AabAe8c64bee8b) | exact match |
| Registry "Institution B (pilot)" (`BeaconProxy`) | [`0x7cf774b6D1eE009A6246E717b1b2E750Ee421Be6`](https://sepolia.etherscan.io/address/0x7cf774b6D1eE009A6246E717b1b2E750Ee421Be6) | exact match |
| Registry "Institution C (pilot)" (`BeaconProxy`) | [`0xE6CAd37Ee4316ddbbA914523161eB7fc905EAE1e`](https://sepolia.etherscan.io/address/0xE6CAd37Ee4316ddbbA914523161eB7fc905EAE1e) | exact match |

Factory owner: `0x2D2aca2010EbC4ADA2a1e58d443Ff686FaC2a5D4`.

| Transaction | What | Gas used | Block |
| --- | --- | --- | --- |
| `0xf3baa1712a19fb7fdc6826a5c4acab3a1b5e2b16bd7cb9841c43dabe0bf24c09` | create implementation | 12,774,279 | 12402839 |
| `0xf0729e03604a38bc0bdce81acfe66658acadd7f5754814aefcbc59027ea57e3f` | create factory (and beacon) | 10,254,499 | 12402841 |
| `0x964c5adb81082575d57414e93b71e4c064cb723b8ab32f95dec3c9d1d50958c5` | deploy registry A | 1,887,720 | 12402842 |
| `0x62b975c3cd54e8a26555077e23adea30708a9d0389ff93261e2f88dc7786255a` | deploy registry B | 1,789,800 | 12402843 |
| `0x9c28229a7dd17705c988e54c8819252d5404e778d896d5f44a2ebda637e54d4d` | deploy registry C | 1,789,800 | 12402844 |

All five succeeded. Together they used 28,496,098 gas and cost 0.0000255 ETH. `v2/sepolia-postcheck.txt` holds the
checks run on-chain afterwards (all pass):

- every address has code;
- the factory's `owner()` and `beacon()` are as expected;
- the beacon's `implementation()` is the deployed implementation, and its `owner()` is the factory;
- each registry's ERC-1967 beacon slot points at the beacon;
- every contract is verified on Sourcify.

`v2/sepolia-deploy-broadcast.json` holds Foundry's broadcast record, which contains transactions and receipts only.

**Beacon verification note.** Sourcify rate-limited the beacon (HTTP 429) during the deployment's own
verification. It was then verified with a separate `forge verify-contract` call. That call compiled
`UpgradeableBeacon` on its own instead of as part of the deployment build, so its metadata digest differs. Sourcify
records the result as `match` (a partial match): the creation and runtime bytecode equal the compiled OpenZeppelin
source, and only the 32-byte metadata digest differs. Sourcify does not upgrade an existing partial match. See the "Deploy and verify v2" section of the top-level README. When it is deployed, its
addresses and Sourcify links belong in this section.

## Frontend audit

**After the fix (`v2/audit-frontend-after-fix.json`): 0 vulnerabilities at every severity.** The fix moved Next.js to
16.5.3, updated the direct dependencies within their majors, and added `pnpm` overrides in
`frontend/pnpm-workspace.yaml`. Each override moves a vulnerable transitive package to its patched release and stays
within one major: es-toolkit `^1.53.1`, minimatch `^11.0.8`, semver `^7.8.6`, ws `^8.23.0`, zod `^4.6.6`. zod 3 has
no patched release, so packages that asked for zod 3 now get zod 4. The only one that runs in the browser,
`@reown/appkit-wallet`, was checked: its 81 zod schemas load and validate under zod 4.6.7. minimatch 11 reaches
build tools only (ts-morph through the shadcn CLI, typescript-eslint).

**In the v2.0.0 archive (`v2/audit-frontend.json`): 2 critical, 38 high.** Every finding there is in a transitive
dependency. Most come in through `shadcn`, whose CLI pulls in
`@modelcontextprotocol/sdk`, `express`, `ts-morph` and `cosmiconfig`; the app imports only its stylesheet
(`shadcn/tailwind.css`). Others come through wallet SDKs (`@privy-io/react-auth` → WalletConnect, `ws`) and
`jspdf` → `dompurify`. The two critical advisories are `proxy-addr` (through shadcn → express) and `cross-spawn`
(through ESLint, a development tool). The application code imports neither. The direct dependencies were updated
within their current major versions on this branch. Newer patch releases published since then (for example
Next.js 16.5.3) are not included in this evidence run.

## Verification test, new gas rules and cost inputs (`v2-performance/`)

Added after the v2.0.0 archive, from a run on 29 December 2026 against the v2 contracts. **Every transcript in it is
fictional** and is generated by `make_docs.py`. No real academic record is used.

| File | What it holds |
| --- | --- |
| `make_docs.py` | generates 100 fictional transcripts with altered, re-saved and re-printed copies |
| `e2e_with_verification_test.mjs` | the end-to-end test with the document and timing checks added |
| `verification-results.json` | outcome counts and every local timing |
| `live_check_2026-12-29.json` | summary of 30 checks from a browser against the Sepolia deployment |
| `gas_v1_*.csv`, `gas_v2_*.csv` | gas per transaction under the `cancun` and `amsterdam` rules |
| `cost_assumptions.csv` | exchange rate, gas prices and list prices used in the cost estimate, with dates |
| `forge-test-56-rerun.txt`, `e2e-40-checks-rerun.json` | independent rerun: 56 / 56 and 40 / 40 |

| Files checked | Count | Result |
| --- | --- | --- |
| Originals and renamed copies | 200 | all active |
| Altered (nine kinds, 100 each) | 900 | none verified |
| Re-saved or re-printed to PDF, content unchanged | 200 | none verified |
| Originals at another institution's registry | 100 | none verified |
| Originals after revocation | 20 | all revoked |

The third row is a limitation: a check confirms the exact issued file, so a failed check is not proof of forgery.
The direct check took a median of 1.1 ms on a local chain and 178 ms against Sepolia, where the files were not registered.

| Operation (median gas) | v1 `cancun` | v2 `cancun` | v1 `amsterdam` | v2 `amsterdam` |
| --- | --- | --- | --- | --- |
| Register one transcript | 268,403 | 112,204 | 1,150,003 | 378,064 |
| Institution registry deployment | 429,842 | 367,404 | 2,116,246 | 1,789,848 |
| Anchor one Merkle root | n/a | 66,936 | n/a | 156,956 |
| Verify a transcript | 67,574 | 0 | 150,394 | 0 |

`amsterdam` is the gas schedule already active on Sepolia. It was run with Foundry 1.10.1 on
`anvil --hardfork amsterdam --gas-limit 1000000000`. The implementation (12,774,279 gas) and factory (10,254,499 gas)
match the Sepolia deployment above exactly.

To repeat the verification test, run `python3 make_docs.py <folder>` (needs `reportlab`, `pypdf`, `qpdf` and
`pdftocairo`), copy `e2e_with_verification_test.mjs` into `backend/test/`, set `DOCS=<folder>` and `EXP_OUT=<file>`,
and run it in place of `test/e2e.mjs` as described below.

## Re-running everything

```bash
git checkout v2.0.0 && git submodule update --init --recursive
forge test -vv
forge coverage --report summary --ir-minimum
slither src/ --config-file slither.config.json
anvil &
forge script script/Benchmark.s.sol:Benchmark --rpc-url http://127.0.0.1:8545 --broadcast --slow \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # Anvil's public test key
python3 analysis/gas_summary.py broadcast/Benchmark.s.sol/31337/run-latest.json \
  analysis/raw/benchmark_v1_receipts.json analysis/raw/benchmark_v1_lifecycle.txt /tmp/gas.csv
diff analysis/gas_results.csv /tmp/gas.csv
# 40 system checks: empty PostgreSQL database with backend/drizzle/0*.sql applied
cd backend && pnpm install --frozen-lockfile && npx tsc --outDir .e2e-dist
DATABASE_URL=postgresql://... BACKEND_DIST=$PWD/.e2e-dist node test/e2e.mjs

git checkout v1.0.0 && git submodule update --init --recursive && forge test -vv
```
