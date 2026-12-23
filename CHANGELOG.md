# Changelog

## [2.0.0] — 2026-12-04 — Security and privacy rework

v2 is a new deployment (new storage layout); it is not an upgrade of the v1 contracts on Ethereum Sepolia.

### Contracts
- Record id bound to the document: `recordId = keccak256(registry, sha256(pdf))`. Duplicate registration of the same
  document is rejected; verification needs only the PDF.
- `verifyDocument(fileHash)` is a public `view` function. v1's `verifyTranscript` was a state-changing
  transaction (67,574 gas) that also required an on-chain access grant.
- Salted per-record holder commitments replace `keccak256(wallet)`; no on-chain student index.
- Metadata CID stored as a hash (CID emitted in the event); v1 stored the full string.
- OpenZeppelin `AccessControl` (multiple registrars per institution), `Pausable`; ERC-7201 namespaced storage.
- Institutions, not the platform, hold the admin role of their own registry.
- Revocation and supersession (`supersedeTranscript`) are terminal and linked; v1 allowed arbitrary status changes.
- Merkle batch anchoring (`anchorBatch`, `verifyBatchLeaf`, `revokeBatchLeaf`).
- Factory: `Ownable2Step`, implementation passed in, `setUniversityActive`.
- Removed on-chain `grantAccess`/`revokeAccess` (consent now off-chain and revocable without gas).
- Removed legacy non-upgradeable `TranscriptRegistry`/`UniversityFactory` and `Counter`.
- Gas (full transaction, same workload): register one transcript 268,403 → 112,204; registry deployment
  429,842 → 367,404. See `analysis/gas_results.csv`.

### Backend
- Authentication rebuilt on verified Privy identity tokens; identities in request bodies are ignored.
- Removed hard-coded bypass tokens (`credaxis-registrar`, `demo_token`) and unsigned-JWT fallback.
- Every route has an explicit access policy; the server refuses to start otherwise. Registrars are scoped to their
  own institution.
- Metadata encrypted (AES-256-GCM, HKDF per-record key) before IPFS pinning; pin metadata carries no personal data.
  v1 pinned plaintext name, student ID, GPA and major.
- Public verification re-reads the chain; database/chain mismatch → `INTEGRITY_MISMATCH`, unreachable chain →
  `CHAIN_UNAVAILABLE`. v1 answered from the database only.
- Removed random file-hash fallback on upload; inputs validated.
- OTP: `crypto.randomInt`, HMAC-SHA256 with pepper, 5-attempt limit, rate limits, sent only to the institution's
  registered address. v1 used `Math.random()`, unkeyed hashes and unlimited attempts.
- Wallet self-binding requires the verified email from the identity token.
- Capability tokens use `crypto.randomBytes` (v1: `Math.random()`).
- CORS restricted to configured origins; registrar emails removed from public responses.
- Student-controlled share links (`/api/access/share`).
- Indexer rewritten for v2 events; mirrors `REGISTRAR_ROLE` grants.
- Idempotent migration `0004_v2_security.sql`.
- End-to-end test `backend/test/e2e.mjs` (40 checks).

### Frontend
- ABIs generated from compiled contracts (`scripts/gen-frontend-abis.py`); v1 frontend used the legacy contract ABI.
- Chain selected by `NEXT_PUBLIC_CHAIN_ID` (default Base Sepolia); v1 was hard-wired to Ethereum Sepolia.
- All API calls authenticated automatically (`AuthFetchBridge`).
- Issuance uses holder commitments and random QR references; corrections are one supersede transaction.
- In-browser document check against the chain on the public verification page; verdict banner.
- Access Hub uses revocable share links.
- Issuance no longer blocked for embedded wallets; requires a wallet with gas.

### MCP server
- No longer returns student names or emails to AI clients.

### Repository and tooling
- CI runs on every pull request: forge fmt/build/test/coverage (Foundry pinned to v1.7.1), Slither, backend
  type-check and unit tests, the end-to-end test against PostgreSQL and Anvil, frontend type-check/lint/build and
  MCP type-check.
- Backend refuses to start with an unsafe production configuration (`backend/lib/config.ts`).
- Frontend lint errors fixed; public portfolio page no longer crashes when it renders a transcript.
- `.env.example` for backend, frontend and MCP list every variable read.
- Dependency updates within the current major versions; unused backend dependencies removed.
- One-off v1 scripts, tracked build output and v1 broadcast runs removed; v1 documents moved to `docs/archive/v1/`.
- Added `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, `CITATION.cff`, `.editorconfig`, `.gitattributes`.
- nodemailer upgraded 8 → 10 (clears the high-severity advisories); Next.js 16.1.6 → 16.5.0; Tailwind CSS 4.3.5;
  the frontend now needs Node.js 22.12 or later.
- Admin UI allowlists read from `NEXT_PUBLIC_ADMIN_EMAILS` / `NEXT_PUBLIC_ADMIN_WALLETS` instead of hardcoded
  addresses; server logs no longer contain emails or names.
- `.claude/` and the stale `bun.lock` are no longer tracked.
- `docs/evidence/` holds the raw output of every test, coverage run, Slither run, end-to-end run and gas benchmark
  for v1 and v2, with checksums.

## [1.0.0] — v1, original system (source commit `e7e1ebf`)

The system described in the authors' 2026 undergraduate thesis, deployed on Ethereum Sepolia (factory
`0x3828Ddf3dC3bdB4f9F838e498e4B5536bb74230e`). Tagged retrospectively as `v1.0.0` at commit `e7e1ebf`, the last
commit before the v2 rework. The entries below are the v1 development history.


## [2026-06-11] — Privy Auth Edge Case Fix

### Fixed
- **Privy embedded wallet auto-bind** (`student-gate.tsx`, `backend/index.ts`): Resolved a critical
  UX/auth gap where email-authenticated students were required to manually click "Bind Wallet" to
  synchronize their Privy embedded wallet with the database. The `StudentGate` component now performs
  a two-stage profile lookup: first by wallet address, then by verified Privy email on a 404. If a
  whitelisted record with no wallet is found, it automatically calls the new `self-bind-wallet`
  endpoint to complete the binding atomically — eliminating all manual steps for email-login students.

### Added
- `GET /api/students/profile/by-email/:email` — email-based profile lookup, preferring unbound
  records (`walletAddress IS NULL`) for the auto-bind flow.
- `PUT /api/students/:id/self-bind-wallet` — secure self-service wallet binding endpoint with email
  ownership verification, null-wallet guard (HTTP 409), global wallet uniqueness check, and
  `AUTO_WALLET_BOUND` audit trail.
- `autoBinding` state in `StudentGate` renders a "Linking Your Identity..." spinner during the
  auto-bind phase for transparent UX.

---

## [2026-06-05] — Audit History & System Hardening

### Fixed
- Test script function signatures to match contract interfaces
- Tuple destructuring issues in coverage mode
- Naming conflicts between test contracts

### Changed
- UniversityFactoryBeacon implementation variable from immutable to regular
- Test contract names for upgradeable version to avoid conflicts

### Added
- Coverage testing configuration
- Coverage documentation
- Testing guide


