# Implementation Plan

## Overview

The tasks run in order:

1. reproduce the bug without spending funds;
2. record the behaviour that must not change;
3. build the bytecode guard;
4. fix the deployment wrapper;
5. update the docs;
6. verify everything with a dry run;
7. ship the repository changes;
8. after the user's live deployment, record the addresses.

## Tasks

- [x] 1. Write the bug exploration test (must fail on the unfixed toolchain)
  - [x] 1.1 Write `v2-inputs/tests/explore-gas-limit.ps1`
    - Takes a `-Forge` path. Runs `DeployBeacon` as a dry run (no `--broadcast`) against Sepolia with `--sender 0x2D2aca2010EbC4ADA2a1e58d443Ff686FaC2a5D4`, in a worktree of `origin/main`, with `PRIVATE_KEY` cleared
    - Reads the `TranscriptRegistryUpgradeable` CREATE gas limit from `broadcast/DeployBeacon.s.sol/11155111/dry-run/run-latest.json` and calls Sepolia's `eth_estimateGas` with the same init code
    - Prints both numbers. Exits 1 if the dry-run limit is below the estimate, otherwise 0
    - _Requirements: 1.1, 1.2, 2.1, 2.2_
  - [x] 1.2 Run the exploration test with the reference forge (1.7.1) and confirm it fails
    - Expected: dry-run limit about 2.37 million, Sepolia estimate about 12.9 million, exit 1. Save the output to `v2-inputs/tests/results/explore-1.7.1.txt`
    - _Requirements: 1.1, 1.2_

- [x] 2. Write preservation checks (must pass on the unfixed code)
  - [x] 2.1 Write `v2-inputs/tests/preserve-checks.ps1` using the reference forge
    - `git diff --name-only v2.0.0 origin/main -- src lib foundry.toml` is empty
    - `forge fmt --check` passes, and `forge test` reports 56 passed and 0 failed
    - Gas benchmark on a local Anvil with `--slow`, summarised with `analysis/gas_summary.py`, is identical to `docs/evidence/v2/gas_results_rerun.csv`
    - `script/DeployBeacon.s.sol` still uses `vm.envOr("PRIVATE_KEY", uint256(0))`, and `deploy-v2.ps1` still clears `PRIVATE_KEY` and signs with `--account btcvs-v2-owner`
    - _Requirements: 3.1, 3.3, 3.6_
  - [x] 2.2 Run the preservation checks on the unfixed code and confirm they pass
    - Save the output to `v2-inputs/tests/results/preserve-before.txt`
    - _Requirements: 3.1, 3.3, 3.6_

- [x] 3. Implement and test the bytecode comparison helper
  - [x] 3.1 Implement `scripts/compare-bytecode.py`
    - Reads two hex files (optional `0x`, surrounding whitespace ignored). Finds each metadata block by the 10-byte prefix `a2 64 69 70 66 73 58 22 12 20` and treats the next 32 bytes as the digest
    - Exits 0 when the lengths match and every differing byte lies inside a digest in either input; otherwise exits 1
    - Prints `len <n>/<m> differing <d> outside-metadata <o> metadata-blocks <k>`
    - Add `scripts/requirements-dev.txt` with `hypothesis`
    - _Requirements: 3.2_
  - [x] 3.2 Write a property test for Property 1: metadata-only changes are accepted
    - **Property 1: metadata-only changes are accepted**
    - In `scripts/test/test_compare_bytecode.py`, with Hypothesis (`max_examples >= 100`), starting from the reference-forge creation code of `TranscriptRegistryUpgradeable` and `UniversityFactoryBeacon`, saved as fixtures under `scripts/test/fixtures/`
    - **Validates: Requirements 3.2**
  - [x] 3.3 Write a property test for Property 2: changes outside digests or length changes are rejected
    - **Property 2: any change outside the digests, or any length change, is rejected**
    - Same file and fixtures; `max_examples >= 100`
    - **Validates: Requirements 3.2**
  - [x] 3.4 Write a property test for Property 3: comparison is symmetric and reflexive
    - **Property 3: comparison is symmetric and reflexive**
    - Same file and fixtures; `max_examples >= 100`
    - **Validates: Requirements 3.2**
  - [x] 3.5 Write example tests for the real Foundry builds
    - Registry from reference and deploy forge: 0 differing bytes, exit 0
    - Factory from both: 96 differing bytes, 0 outside metadata, exit 0
    - Registry with one opcode byte flipped: exit 1. Registry with one appended byte: exit 1
    - _Requirements: 3.2_

- [x] 4. Implement the fix in the deployment wrapper
  - [x] 4.1 Create `v2-inputs/deploy-v2.functions.ps1`
    - `Assert-ForgeVersion($forge, '1.10.1')`: parses `forge --version`; stops if lower
    - `Assert-ReleaseBytecode($forgeRef, $forgeDeploy, $workdir)`: writes `forge inspect <C> bytecode` from both versions for `TranscriptRegistryUpgradeable` and `UniversityFactoryBeacon`, runs `scripts/compare-bytecode.py`, and stops on exit 1
    - `Invoke-GasPreflight($forgeDeploy, $sender, $rpc)`: the logic of task 1.1 as a function; stops if the limit is below the estimate
    - `Assert-BroadcastSucceeded($exitCode, $runFile, $rpc)`: stops on a non-zero exit code. Fetches the receipt of every transaction hash in `$runFile` with `cast receipt`. A missing receipt or status 0 is a failure, reported with its hash and "no later transaction was sent; nothing after it is deployed"
    - `Assert-HasCode($addr, $name, $rpc)`: stops with "<name> at <addr> has no code" when the code is `0x`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.2_
  - [x] 4.2 Wire the functions into `v2-inputs/deploy-v2.ps1`
    - Dot-source the functions file and add a `-DryRun` switch. Use the deploy forge and cast for steps 5–6 and the version check, and the reference forge only for the bytecode guard
    - Add step 1b (version) and step 1c (bytecode guard) after the source check. Add step 5a (gas preflight) before the broadcast. Exit after 5a when `-DryRun` is set
    - Replace the old exit-code check after the broadcast with `Assert-BroadcastSucceeded`. Call `Assert-HasCode` for the implementation, factory and beacon before any `cast call` in step 6
    - Leave steps 1–4, keystore signing and the clearing of `PRIVATE_KEY` unchanged
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.3, 3.4, 3.5_
  - [x] 4.3 Write example tests for the failure handling: `v2-inputs/tests/failure-handling.ps1`
    - `Assert-BroadcastSucceeded 1 v2-inputs/fixtures/failed-run-2026-12-23.json` stops and prints `0xab9722332f30e38ef94b18d93aac456c6058e4bf0ca49cab4f9218c10819b19d`
    - `Assert-BroadcastSucceeded 0` with the same file also stops, because the receipt status on-chain is 0
    - `Assert-HasCode 0x3b74D07ABF5A11EeC918CC06FF218119b29d28A6` stops. `Assert-HasCode` on the v1 factory passes
    - `Assert-ForgeVersion` stops for the reference forge and passes for the deploy forge
    - _Requirements: 2.3, 2.4, 2.5, 2.1_

- [x] 5. Update documentation
  - [x] 5.1 Update the README "Deploy and verify v2" section
    - State that live deployments need Foundry 1.10.1 or later, and why (Sepolia prices contract creation about 7 times higher than 1.7.1 simulates). State that CI and the evidence stay on 1.7.1
    - Add the `python scripts/compare-bytecode.py` check. Keep the `--account`/`--sender` keystore flow and `--slow`
    - _Requirements: 1.6, 2.6_
  - [x] 5.2 Add a gas-cost note to the "v2 on-chain deployment" section of `docs/evidence/README.md`
    - The published figures come from a local `cancun` EVM. List Sepolia's `eth_estimateGas` results (implementation 12,876,829; factory about 10.3 million; script total 37,489,142 from the Foundry 1.10.1 dry run). Do not change any file listed in `SHA256SUMS`
    - _Requirements: 3.6_

- [x] 6. Checkpoint: verify the fix without spending funds
  - [x] 6.1 Run the exploration test with the deploy forge (1.10.1) and confirm it now passes
    - Save to `v2-inputs/tests/results/explore-1.10.1.txt`. Run `pip install --user -r scripts/requirements-dev.txt` and `python -m pytest scripts/test -q`; all property and example tests pass
    - _Requirements: 2.1, 2.2, 3.2_
  - [x] 6.2 Re-run the preservation checks and the failure-handling tests, and confirm both pass
    - Save to `v2-inputs/tests/results/preserve-after.txt` and `failure-handling.txt`. Ask the user if anything fails
    - _Requirements: 2.3, 2.4, 2.5, 3.1, 3.3, 3.6_
  - [-] 6.3 Run `deploy-v2.ps1 -DryRun` against Sepolia
    - Steps 1–4 skip themselves, the bytecode guard passes, the gas preflight passes, and nothing is broadcast (the wallet nonce stays 1)
    - _Requirements: 2.1, 2.2, 3.2, 3.4_

- [x] 7. Ship the repository changes
  - [~] 7.1 Commit `scripts/compare-bytecode.py`, `scripts/requirements-dev.txt`, `scripts/test/`, `README.md` and `docs/evidence/README.md` on a branch, open a PR, wait for all CI checks, and merge with a merge commit
    - Check first that `src/`, `lib/` and `foundry.toml` are unchanged from `v2.0.0`
    - _Requirements: 2.6, 3.1, 3.2, 3.6_

- [x] 8. Live deployment (run by the user)
  - [~] 8.1 The user runs `powershell -ExecutionPolicy Bypass -File C:\Users\user\Desktop\v2-inputs\deploy-v2.ps1` and enters the `btcvs-v2-owner` password
    - Expected: the implementation, factory, beacon and three pilot registries are deployed and verified on Sourcify, and the summary is written to `v2-inputs/deploy-v2-result.txt`
    - _Requirements: 2.1, 2.3, 2.5, 3.5_
  - [~] 8.2 Record the deployment in the repository
    - Add the addresses, Sourcify status, transaction hashes and gas used to the "v2 on-chain deployment" sections of `docs/evidence/README.md` and `README.md`. Check each address with `Assert-HasCode` and `owner()` (expected `0x2D2a…a5D4`). Open a PR, wait for CI, and merge
    - _Requirements: 3.5, 3.6_

## Notes

- `v2-inputs/` means `C:\Users\user\Desktop\v2-inputs`, outside the repo. Other paths are relative to the repo.
- Deploy forge: `~/.foundry/bin` (1.10.1). Reference forge: `~/.foundry/v171` (1.7.1, the CI pin).
- No task broadcasts a transaction or reads `.env`. Only task 8.1, run by the user with the keystore password,
  spends funds (about 0.0075 ETH; the wallet holds 0.19999 ETH).
- Task 3.4 is optional.
- The test fixture `v2-inputs/fixtures/failed-run-2026-12-23.json` was saved before the next run of `deploy-v2.ps1`
  could delete the worktree it came from.
- `src/`, `lib/` and `foundry.toml` must stay identical to `v2.0.0` throughout.
