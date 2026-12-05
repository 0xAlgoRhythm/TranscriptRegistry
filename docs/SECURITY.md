# BTCVS v2 security notes and threat model

This document states what the system protects, against whom, and what it does not protect. It is not an audit.
**No external security audit has been performed.** Do not use real student records on a public mainnet until one has.

## Assets

1. Integrity of the statement "institution X issued this exact transcript and has not revoked it".
2. Confidentiality of student personal data (name, ID, grades, email, wallet).
3. Availability of verification.

## Trust assumptions

| Party | Trusted for | Not trusted for |
| --- | --- | --- |
| Blockchain (Base) | Ordering and persistence of records | Confidentiality (everything on it is public) |
| Institution registrar | Issuing truthful transcripts | Anything outside its own registry |
| Platform (factory owner) | Shipping correct contract upgrades; running the API honestly for convenience features | Deciding validity (verifiers can bypass the API) |
| Privy | Authenticating users; key custody of embedded wallets | — |
| Pinata/IPFS | Availability of ciphertext | Confidentiality (content is encrypted before pinning) |
| BTCVS database | Indexing; storing personal data under access control | Validity (always re-checked on-chain) |

## STRIDE summary

| Threat | Example | Mitigation in v2 | Residual risk |
| --- | --- | --- | --- |
| Spoofing | Caller claims to be a registrar by sending its address | Identity from verified Privy token only; roles from DB mirror of on-chain grants | Compromised Privy account or registrar device |
| Spoofing | Attacker binds own wallet to a student record | Self-bind requires the token's verified email to match the record | Compromised student email |
| Tampering | Edit the database to show a fake "verified" | Verification re-reads chain; record id bound to document hash; cidHash compared | None for path 1; path 2 depends on chain RPC honesty |
| Tampering | Alter a PDF | SHA-256 mismatch: altered file has no record | — |
| Tampering | Malicious contract upgrade | Only factory owner can upgrade; ERC-7201 storage | Owner key compromise. Use a multisig + timelock before production |
| Repudiation | Registrar denies issuing | On-chain registrar address per event; audit log | — |
| Information disclosure | Personal data on IPFS (v1 pinned plaintext JSON) | AES-256-GCM before pinning; pin metadata has no personal data | Master key compromise exposes metadata; rotate and re-pin |
| Information disclosure | Linking records via `keccak(wallet)` (v1) | Salted per-record commitments; no student index on-chain | Timing/volume analysis of a registry |
| Information disclosure | Open API listing students (v1) | Route policies; registrar scoping; no emails in public responses | — |
| Denial of service | OTP brute force (v1: unlimited guesses) | HMAC-peppered OTP, 5 attempts per code, per-route rate limits | Rate limits are per instance (use a shared store when scaling out) |
| Elevation of privilege | v1 accepted hard-coded tokens `credaxis-registrar`, `demo_token` | Removed; dev mode refused when `NODE_ENV=production` | Misconfigured staging environments |

## Verification performed

* 56 Foundry tests (unit, fuzz, invariant). Line coverage 93.9% (registry) and 100% (factory).
* Slither 0.11.6 with all 102 detectors on `src/`: 0 findings (`analysis/` has the command).
  Slither 0.11.3 additionally reports one low-severity `reentrancy-events` result:
  `UniversityFactoryBeacon.upgradeImplementation` emits `ImplementationUpgraded` after `beacon.upgradeTo`.
  It is not exploitable (owner-only; the callee is the factory's own `UpgradeableBeacon`) and is triaged by ID in
  `slither.db.json`, so it reappears for review if that code changes. `slither.config.json` holds the settings.
* 40-check end-to-end test (`backend/test/e2e.mjs`): real contracts on Anvil, real API and indexer, PostgreSQL,
  mock Pinata. Covers authentication, cross-institution isolation, encryption of pinned data, tamper detection,
  chain-unavailable handling, revocation, OTP brute-force limits, and wallet-hijack prevention.

## Known limitations

* Upgrades are immediate. Add a `TimelockController` as factory owner before production.
* GDPR/Ghana Data Protection Act "erasure": on-chain data is non-personal, but ciphertext on IPFS cannot be
  guaranteed deleted. Key destruction (crypto-shredding) is the intended erasure mechanism; per-record keys are
  derived, so true per-record shredding needs stored random keys instead. Not implemented.
* Registrars pay gas themselves; no paymaster.
* Rate limiting is in-memory.
* The indexer trusts its RPC endpoint; run your own node or use several providers for production.
