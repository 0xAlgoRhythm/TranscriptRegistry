# Design: Sepolia v2 deployment runs out of gas

## Overview

The v2 deployment to Ethereum Sepolia reverts because Foundry 1.7.1 simulates an older gas schedule than Sepolia
now uses. Its gas limits are about one seventh of what the network charges. The fix runs live deployments with a
Foundry version that matches the network, and adds three guards:

- a gas preflight that compares Foundry's limit with Sepolia's own estimate before anything is sent;
- a bytecode guard proving the deployed code is the `v2.0.0` release code;
- correct handling of a failed broadcast.

The README is updated so that other deployers don't repeat the failure.

## Glossary

| Term | Meaning |
| --- | --- |
| Deploy forge | The Foundry binary used for live deployments: 1.10.1, in `~/.foundry/bin` |
| Reference forge | Foundry 1.7.1, in `~/.foundry/v171`. It is pinned in CI and produced the published evidence |
| Dry run | `forge script` without `--broadcast`. It simulates against the RPC and writes `broadcast/.../dry-run/run-latest.json`, but sends nothing |
| Gas preflight | Comparing the dry run's gas limit for the implementation creation with Sepolia's `eth_estimateGas` for the same init code |
| Metadata digest | The 32-byte IPFS hash of the compiler's metadata JSON. It appears in a CBOR block at the end of each contract's bytecode, and does not affect execution |
| Release code | Bytecode compiled from the `src/`, `lib/` and `foundry.toml` of tag `v2.0.0` |

## Bug Details

| Item | Value |
| --- | --- |
| Failed transaction | `0xab9722332f30e38ef94b18d93aac456c6058e4bf0ca49cab4f9218c10819b19d`, Sepolia block 12395582 |
| What it was | CREATE of `TranscriptRegistryUpgradeable` (8,272 bytes of init code) from `0x2D2a…a5D4` |
| Gas limit / gas used | 2,367,283 / 2,367,283, status 0 (out of gas) |
| Limit origin | Foundry 1.7.1's local estimate, 1,820,987, × 1.3 (the default `--gas-estimate-multiplier`) |
| Sepolia's estimate for the same init code | 12,876,829 (`eth_estimateGas`, client `reth/v2.12.1`) |
| Whole-script estimate | 5,863,477 (Foundry 1.7.1 dry run) against 37,489,142 (Foundry 1.10.1 dry run) |
| State after the failure | Nothing deployed; owner wallet nonce 1, balance 0.19999 ETH; v1 factory already owned by `0x2D2a…a5D4` |
| Secondary defects | Simulated addresses printed as results; the script continued after the error; step 6 crashed on a null value (1.3–1.5) |

## Expected Behavior

Every deployment transaction gets a gas limit at least as high as Sepolia's own estimate, and the script proves
this before sending anything. If any check or transaction fails, the script stops with a clear message, and
nothing after the failure is sent. The deployed code is the `v2.0.0` release code, differing from the published
1.7.1 build only inside metadata digests. Signing, wallet handling, verification and the published measurements
are unchanged. (2.1–2.6, 3.1–3.6)

## Hypothesized Root Cause

Sepolia's current hardfork prices contract creation much higher than the schedule Foundry 1.7.1 implements. The
evidence:

- The ratio between Sepolia's estimate and 1.7.1's estimate is 7.07 for the implementation and about 6.9 for the
  factory. A 1.3 safety margin cannot cover a gap that large.
- Foundry 1.10.1, run against the same RPC, estimates 37.5 million gas for the script, against 5.9 million for
  1.7.1. Its EVM therefore implements the newer schedule.
- The local benchmark (Anvil, `cancun`) still reproduces the published figures exactly. The contracts haven't
  changed; only the network's pricing has.

The secondary defects come from the wrapper script. It checked only whether a broadcast file existed, not the exit
code or the receipt statuses. It also read the factory with `cast call` without checking that the address had
code.

## Fix Implementation

1. **Toolchain.** `deploy-v2.ps1` resolves the deploy forge and cast (1.10.1) and the reference forge (1.7.1). It
   checks the deploy forge's version before doing anything else.
2. **Bytecode guard.** `scripts/compare-bytecode.py` (new, in the repo) compares creation code from the reference
   and deploy builds of `TranscriptRegistryUpgradeable` and `UniversityFactoryBeacon`, and allows differences only
   inside metadata digests.
3. **Gas preflight.** A dry run with the deploy forge; the implementation CREATE's gas limit is read from the dry-run
   file and compared with `eth_estimateGas`.
4. **Broadcast checks.** After `forge script --broadcast`, the script checks the exit code and every receipt's
   status, and reports the first failure.
5. **Address checks.** `Assert-HasCode` runs before every `cast call` in step 6.
6. **Docs.** The README states the minimum Foundry version for live deployments. `docs/evidence/README.md` explains
   why Sepolia costs differ from the published local figures.

Details of each piece are in "Components and interfaces".

### Key decisions

| Decision | Chosen | Alternatives considered | Reason |
| --- | --- | --- | --- |
| How to get correct gas limits | Deploy with Foundry 1.10.1 (installed at `~/.foundry/bin`) | Raise `--gas-estimate-multiplier` on 1.7.1; `--skip-simulation`; hand-set `--gas-limit` | A multiplier or fixed limit would have to be guessed per transaction, and the proxy creations were never measured on Sepolia. Foundry 1.10.1's simulation gives 37,489,142 gas for the whole script, which agrees with Sepolia's per-transaction `eth_estimateGas` results |
| CI toolchain | Keep Foundry 1.7.1 | Move CI to 1.10.1 | The published tests, coverage and gas figures were produced with 1.7.1 on a local `cancun` EVM. Changing CI is out of scope and would change measured numbers (3.6) |
| Proof that the deployed code is the release code | Byte-compare creation code from both Foundry versions; allow differences only inside Solidity metadata digests | Trust that the same solc gives the same output | The factory's metadata digests do differ between the two versions (96 bytes, all inside digests). An explicit check stops the deployment if anything else ever differs (3.2) |
| Where the fix lives | `deploy-v2.ps1` (one-off, outside the repo) for the run; `scripts/compare-bytecode.py` and the README in the repo | Move the whole deploy wrapper into the repo | `deploy-v2.ps1` contains steps specific to this hand-over (funding, v1 ownership). The bytecode comparison and the version requirement are useful to every deployer |

## Architecture

```mermaid
flowchart TD
    A[Step 1: worktree of origin/main] --> B{src/ lib/ foundry.toml<br/>equal to v2.0.0?}
    B -- no --> X1[Stop: sources differ]
    B -- yes --> C[Step 1b: toolchain check<br/>deploy forge >= 1.10.1]
    C --> D[Step 1c: bytecode guard<br/>1.7.1 build vs deploy build]
    D -- non-metadata byte differs --> X2[Stop: not the release code]
    D -- metadata only --> E[Steps 2-4: wallet, funding, v1 handover<br/>skipped when already done]
    E --> F[Step 5a: dry run with deploy forge<br/>read gas limit of implementation creation]
    F --> G{dry-run limit >= Sepolia eth_estimateGas?}
    G -- no --> X3[Stop before sending anything]
    G -- yes --> H[Step 5b: forge script --broadcast --slow --verify]
    H --> I{exit code 0 and every receipt status 1?}
    I -- no --> X4[Report failed tx hash,<br/>'no later transaction was sent', stop]
    I -- yes --> J[Step 6: collect addresses<br/>Assert-HasCode for each]
    J --> K[Sourcify status per address,<br/>summary file: addresses and hashes only]
```

## Components and interfaces

### `deploy-v2.ps1` and `deploy-v2.functions.ps1` (in `C:\Users\user\Desktop\v2-inputs`, run by the user)

The check functions live in `deploy-v2.functions.ps1`. `deploy-v2.ps1` dot-sources that file, so tests can load the
functions without running a deployment. A `-DryRun` switch makes `deploy-v2.ps1` stop after the gas preflight.

| Function / step | Behaviour | Requirements |
| --- | --- | --- |
| `$forgeDeploy`, `$castDeploy` | Paths to the Foundry 1.10.1 binaries in `~/.foundry/bin`. `Assert-ForgeVersion` parses `forge --version` and stops if the version is below 1.10.1 | 2.1 |
| `$forgeRef` | Path to Foundry 1.7.1 (`~/.foundry/v171`), used only for the bytecode guard | 3.2 |
| Step 1 (unchanged) | Worktree of `origin/main`. Stop if `src/`, `lib/` or `foundry.toml` differ from `v2.0.0` | 3.1 |
| `Assert-ReleaseBytecode` | For `TranscriptRegistryUpgradeable` and `UniversityFactoryBeacon`, writes `forge inspect <C> bytecode` from both versions to temp files and runs `scripts/compare-bytecode.py`. Stops on a non-zero exit | 3.2 |
| Steps 2–4 (unchanged) | Keystore `btcvs-v2-owner`; clear `PRIVATE_KEY`; skip funding and v1 handover when already done | 3.3, 3.4 |
| `Invoke-GasPreflight` | Runs the deploy script without `--broadcast`, with `--sender` and the deploy forge. Reads `broadcast/DeployBeacon.s.sol/11155111/dry-run/run-latest.json`, takes the gas limit of the `TranscriptRegistryUpgradeable` CREATE, and calls `eth_estimateGas` on Sepolia with the same init code. Stops if the dry-run limit is lower. Prints both numbers | 1.2, 2.2 |
| Step 5 broadcast | Same `forge script` flags, using the deploy forge. Afterwards, `Assert-BroadcastSucceeded` checks the exit code. It then takes every transaction hash in `run-latest.json` and fetches its receipt on-chain with `cast receipt`, because Foundry does not always save the receipt of a failed transaction: the failed run of 23 December saved 2 transactions and 0 receipts. A missing receipt or status 0 counts as a failure. On failure it prints the failed hash and "no later transaction was sent; nothing after it is deployed", then stops | 2.3, 2.4 |
| `Assert-HasCode($addr, $name)` | `cast code`; stops with "<name> at <addr> has no code" when the result is `0x` | 2.5 |
| Step 6 | Uses `Assert-HasCode` for the implementation, factory and beacon before any `cast call`; then the Sourcify status and the summary file (addresses and hashes only) | 2.5, 3.5 |

### `scripts/compare-bytecode.py` (new, in the repo)

```
usage: compare-bytecode.py <a.hex> <b.hex>
exit 0  same length, and every differing byte lies inside a Solidity CBOR metadata digest
exit 1  lengths differ, or a byte outside the metadata digests differs
stdout  "len <n>/<m> differing <d> outside-metadata <o> metadata-blocks <k>"
```

Metadata digest location: each Solidity CBOR metadata block starts with
`a2 64 69 70 66 73 58 22 12 20` (`{"ipfs": bytes(34)}` holding a multihash: sha2-256, length 32). The 32 bytes after
that prefix are the digest. The script finds every occurrence in either input and allows differences only inside
those 32-byte spans. The probe script used during diagnosis started the span one byte early and so missed the last
digest byte. The new script anchors on the full 10-byte prefix to avoid that error.

### `README.md`, section "Deploy and verify v2"

The section gets a note:

- live deployments need Foundry 1.10.1 or later, because Sepolia's current gas schedule makes contract creation
  about 7 times more expensive than Foundry 1.7.1 simulates;
- CI and `docs/evidence/` keep 1.7.1 so the published local measurements reproduce;
- run `python scripts/compare-bytecode.py` to confirm the deployed build is the release code.

The section's commands keep the keystore flow (`--account`, `--sender`) and add `--slow`. (2.6)

### `docs/evidence/README.md`, section "v2 on-chain deployment"

The section gets a short paragraph: the published gas figures were measured on a local `cancun` EVM; on Sepolia the
creation transactions cost more because of the network's current gas schedule; the per-transaction
`eth_estimateGas` values are listed. Addresses are added after the user's run. (3.6)

## Data models

| Artefact | Fields used |
| --- | --- |
| `broadcast/DeployBeacon.s.sol/11155111/dry-run/run-latest.json` | `transactions[].transactionType`, `.contractName`, `.transaction.gas`, `.transaction.input` |
| `broadcast/DeployBeacon.s.sol/11155111/run-latest.json` | the same, plus `receipts[].transactionHash`, `.status`, `.gasUsed`, `.contractAddress` |
| `deploy-v2-result.txt` | chain id, owner, implementation, factory, beacon, pilot registries, Sourcify status per address, transaction hashes with status and gas. No secrets |

## Error handling

| Condition | Response | Funds at risk |
| --- | --- | --- |
| Deploy forge missing or older than 1.10.1 | Stop in step 1b with the install path to use | none |
| Non-metadata bytecode difference | Stop in step 1c, print the compare output | none |
| Dry-run gas limit below Sepolia's estimate | Stop before broadcast, print both numbers | none |
| `eth_estimateGas` call fails (RPC error) | Stop and ask the user to retry; do not broadcast without the check | none |
| A broadcast transaction reverts | Stop, print its hash and "no later transaction was sent". With `--slow`, Foundry stops after the first failure | the failed transaction's fee only |
| Address without code in step 6 | Stop with the contract name and address | none |
| Re-run after a partial success | Steps 2–4 skip themselves. A deployment that partly succeeded (some contracts created) needs manual review: the script stops if the factory already has code at the predicted address | none |

## Correctness Properties

Only the bytecode comparison is a pure function over generatable inputs, so it is the only part covered by
property-based tests. Everything else is network-dependent orchestration and is covered by the example and
integration tests below.

Library: Hypothesis (Python), at least 100 examples per property. It is not installed yet. It is added as a dev
dependency in `scripts/requirements-dev.txt`, and the tests live in `scripts/test/test_compare_bytecode.py`. Generated cases start from the real compiled
creation code of `TranscriptRegistryUpgradeable` and `UniversityFactoryBeacon`, which hold 1 and 3 metadata blocks.

### Property 1: metadata-only changes are accepted

For all compiled bytecodes `b`, and for all non-empty sets of byte positions `S` that lie inside `b`'s metadata
digests, replacing the bytes at `S` with arbitrary different values gives a bytecode `b'` that
`compare-bytecode.py b b'` accepts (exit 0). The reported count of differing bytes equals `|S|`, and the reported
count outside metadata is 0.

**Validates: Requirements 3.2**

### Property 2: any change outside the digests, or any length change, is rejected

For all compiled bytecodes `b`, and for all byte positions `p` outside `b`'s metadata digests, replacing the byte at
`p` with any different value is rejected (exit 1), even when digest bytes are changed too. Inserting or deleting
any number of bytes at any position is also rejected.

**Validates: Requirements 3.2**

### Property 3: comparison is symmetric and reflexive

For all compiled bytecodes `a` and mutations `b` of `a`, `compare-bytecode.py a b` and `compare-bytecode.py b a`
give the same exit code, and `compare-bytecode.py a a` exits 0 with 0 differing bytes.

**Validates: Requirements 3.2**

## Testing strategy

Property-based testing covers only `compare-bytecode.py` (Properties 1–3). The rest of the change is a PowerShell
orchestration script and documentation whose behaviour is side effects against a live network. Example-based and
integration tests fit that better:

- **Exploration (bug reproduction, must fail on unfixed code).** Run `Invoke-GasPreflight` with Foundry 1.7.1 as the
  deploy forge. It must stop and report a dry-run limit below Sepolia's estimate (about 2.37 million against about
  12.9 million). This reproduces the defect without sending a transaction.
- **Fix check.** Run `Invoke-GasPreflight` with Foundry 1.10.1. The dry-run limit must be at least Sepolia's estimate
  for the implementation creation.
- **`compare-bytecode.py` examples.**
  - The registry built by both versions: 0 differing bytes, exit 0.
  - The factory built by both versions: 96 differing bytes, all inside digests, exit 0.
  - A copy of the registry with one opcode byte flipped: exit 1.
  - A copy with one extra byte: exit 1.
- **Failure handling.** Point `Assert-BroadcastSucceeded` at the broadcast file saved from the failed run of
  23 December (`v2-inputs/fixtures/failed-run-2026-12-23.json`, 2 transactions, 0 receipts). It must look up the
  receipt on-chain (status 0), stop, and print hash `0xab9722…19b19d`. Run `Assert-HasCode` against `0x3b74…28A6`;
  it must stop.
- **Preservation.**
  - `forge test` with 1.7.1: 56/56.
  - `forge fmt --check`: clean.
  - Gas benchmark re-run with 1.7.1 and `--slow`: matches `docs/evidence/v2/gas_results_rerun.csv`.
  - `src/`, `lib/`, `foundry.toml` unchanged from `v2.0.0`.
  - `PRIVATE_KEY` cleared and keystore signing unchanged in the script.
- **Integration (no funds).** The full `deploy-v2.ps1` flow up to the end of the preflight, against Sepolia, with the
  dry run only.
- **Live run.** The user runs `deploy-v2.ps1`. The expected cost is 37.5 million gas × about 0.2 gwei, roughly
  0.0075 ETH; the wallet holds 0.19999 ETH.
