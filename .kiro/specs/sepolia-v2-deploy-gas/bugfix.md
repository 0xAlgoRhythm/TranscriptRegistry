# Bugfix Requirements Document

## Introduction

Deploying BTCVS v2 to Ethereum Sepolia with `deploy-v2.ps1` fails on the first transaction. The script runs
`forge script script/DeployBeacon.s.sol:DeployBeacon --broadcast --slow` with Foundry 1.7.1, the version pinned in
CI. Foundry sets each transaction's gas limit to its local simulation multiplied by 1.3. Foundry 1.7.1 simulates
Sepolia with an older gas schedule, so its estimates are far too low:

| Transaction | Foundry 1.7.1 estimate | Sepolia `eth_estimateGas` |
| --- | --- | --- |
| Implementation creation (`TranscriptRegistryUpgradeable`) | 1,820,987 (limit 2,367,283) | 12,876,829 |
| Factory creation (`UniversityFactoryBeacon`) | about 1.5 million | about 10.3 million |
| Whole script (5 transactions) | 5,863,477 | 37,489,142 (Foundry 1.10.1 simulation) |

On 23 December 2026 the implementation creation (transaction `0xab9722…19b19d`, block 12395582) used its entire
2,367,283 gas limit and reverted. Nothing was deployed. The new owner wallet `0x2D2a…a5D4` spent about 2.6 × 10⁻¹⁰ ETH
and its nonce moved to 1. The wallet creation, the funding, and the handover of the v1 factory to the new wallet had
already succeeded before the failure.

The same problem affects anyone who follows the "Deploy and verify v2" steps in `README.md` with the Foundry version
pinned in CI.

The two Foundry versions compile `TranscriptRegistryUpgradeable` to identical bytecode. For
`UniversityFactoryBeacon`, they differ only inside the three embedded Solidity metadata digests.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN `deploy-v2.ps1` broadcasts `DeployBeacon` to Ethereum Sepolia with Foundry 1.7.1 THEN the system sets the implementation creation's gas limit to 2,367,283, below the 12,876,829 that Sepolia charges, and the transaction runs out of gas and reverts

1.2 WHEN the deployment is started THEN the system sends the first transaction without comparing its gas limit to Sepolia's own estimate, so the mismatch is found only after a transaction is mined and paid for

1.3 WHEN a broadcast transaction fails THEN the system still prints the simulated implementation, factory and beacon addresses under "Logs", although none of them were deployed

1.4 WHEN `forge script` exits with an error after a transaction was mined THEN the system continues to the address-collection step, because it only stops when no broadcast file exists

1.5 WHEN the address-collection step reads from an address that has no code THEN the system crashes with "You cannot call a method on a null-valued expression" instead of reporting that the contract is missing

1.6 WHEN a user follows the README "Deploy and verify v2" steps with the Foundry version pinned in CI THEN the system fails in the same way, because the README does not state a minimum Foundry version for live deployments

### Expected Behavior (Correct)

2.1 WHEN `deploy-v2.ps1` broadcasts `DeployBeacon` to Ethereum Sepolia THEN the system SHALL use a Foundry version whose simulation matches Sepolia's current gas schedule, so every deployment transaction receives enough gas and succeeds

2.2 WHEN the deployment is started THEN the system SHALL compare the simulated gas of the implementation creation with Sepolia's `eth_estimateGas` result and SHALL stop before sending any transaction if the simulated gas is lower

2.3 WHEN a broadcast transaction fails THEN the system SHALL report which transaction failed and SHALL state that no later transaction was sent, without presenting simulated addresses as deployed results

2.4 WHEN `forge script` exits with an error THEN the system SHALL stop before the address-collection step, whether or not a broadcast file was written

2.5 WHEN the address-collection step handles an address THEN the system SHALL check that the address has code before reading from it, and SHALL report missing code as a failure

2.6 WHEN a user reads the README "Deploy and verify v2" steps THEN the system SHALL state the minimum Foundry version for live deployments and explain that the CI pin is kept for reproducing the published measurements

### Unchanged Behavior (Regression Prevention)

3.1 WHEN the deployment runs THEN the system SHALL CONTINUE TO deploy contracts compiled from `src/`, `lib/` and `foundry.toml` identical to the `v2.0.0` tag, and SHALL CONTINUE TO stop if they differ

3.2 WHEN the deployment is built with the newer Foundry version THEN the system SHALL CONTINUE TO produce creation bytecode identical to the Foundry 1.7.1 build except inside Solidity metadata digests, and SHALL stop if any other byte differs

3.3 WHEN the deployment signs transactions THEN the system SHALL CONTINUE TO sign with the `btcvs-v2-owner` keystore, SHALL CONTINUE TO clear `PRIVATE_KEY` from the environment, and SHALL CONTINUE TO make the keystore wallet the v2 factory owner

3.4 WHEN the wallet already exists, is funded, and owns the v1 factory THEN the system SHALL CONTINUE TO skip wallet creation, funding and the v1 handover without asking for the old key

3.5 WHEN the deployment succeeds THEN the system SHALL CONTINUE TO deploy the implementation, factory, beacon and three pilot registries, verify the sources on Sourcify, and write a summary that contains addresses and transaction hashes only

3.6 WHEN CI and the local evaluation run THEN the system SHALL CONTINUE TO use Foundry 1.7.1, pass 56/56 contract tests, and reproduce the published gas figures in `analysis/gas_results.csv` on the local EVM
