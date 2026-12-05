# BTCVS v2 architecture

BTCVS (Blockchain Transcript and Credential Verification System) lets a university register a fingerprint of
each issued transcript on a public blockchain, so that anyone holding the PDF can confirm it is authentic and
current without contacting the university. The design rule of v2 is: **the chain decides validity, the database
only indexes, and no personal data is ever published.**

## Components

| Layer | Technology | Holds | Trust role |
| --- | --- | --- | --- |
| Smart contracts | Solidity 0.8.24, OpenZeppelin 5.5 (upgradeable), Foundry | Record status, document-bound record ids, holder commitments, Merkle batch roots | Authoritative |
| Backend API | Hono (TypeScript), PostgreSQL, Drizzle ORM | Student accounts, plaintext metadata, consent links, index of chain events | Access control and convenience; never trusted for validity |
| Indexer | viem log polling | Mirror of on-chain events, including REGISTRAR_ROLE grants | Cache |
| Storage | IPFS via Pinata | AES-256-GCM ciphertext of transcript metadata | Availability only |
| Frontend | Next.js 16, wagmi, Privy | Nothing persistent | Signs transactions with the user's own wallet |

## On-chain data model (per institution registry)

```
recordId         = keccak256(abi.encode(registryAddress, sha256(transcriptPdf)))
holderCommitment = keccak256(abi.encode(studentWallet, salt))        salt: 32 random bytes, kept off-chain
cidHash          = keccak256(bytes(metadataCID))                      CID of the encrypted metadata
Record           = { holderCommitment, cidHash, issuedAt, revokedAt, status, supersededBy }
status           ∈ { None, Active, Revoked, Superseded }              Revoked and Superseded are terminal
```

Binding the record id to the document hash means a verifier who has the PDF needs no identifier and no server:
hash the file, call `verifyDocument(sha256)`, read the status. The same PDF cannot be registered twice in a
registry, and a document registered at one institution does not verify at another.

Per-record salts make holder commitments unlinkable: an observer of the chain cannot tell that two records belong
to the same student, and cannot test a guessed wallet without the salt. v1 stored `keccak256(wallet)`, which links
all of a student's records and can be checked against any known wallet.

### Anchoring modes

* **Per-record** (`registerTranscript`, `registerTranscripts`): one storage record per transcript; individual
  status is readable directly.
* **Merkle batch** (`anchorBatch`): one root per issuance batch; a verifier supplies the leaf data and proof
  (OpenZeppelin `StandardMerkleTree` encoding). Individual leaves can still be revoked (`revokeBatchLeaf`).
  Cost is constant per batch; see `analysis/gas_results.csv`.

### Roles

| Role | Held by | Can |
| --- | --- | --- |
| Factory owner (platform) | Platform multisig (recommended) | Deploy registries, upgrade the shared implementation, set directory flags |
| `DEFAULT_ADMIN_ROLE` (per registry) | The institution | Grant and revoke registrars, pause issuance |
| `REGISTRAR_ROLE` (per registry) | Registry staff wallets | Register, revoke, supersede, anchor batches |

The platform owner does **not** hold any role inside an institution's registry. Upgrades remain a platform power;
see `docs/SECURITY.md`.

## Issuance flow

```mermaid
sequenceDiagram
  participant R as Registrar (browser wallet)
  participant API as Backend
  participant IPFS as Pinata/IPFS
  participant C as Registry contract
  participant I as Indexer
  R->>R: generate transcript PDF with random QR reference; SHA-256 in browser
  R->>API: POST /api/ipfs/upload {fileHash, student, programme...} (identity token)
  API->>API: check caller is registrar of this registry and student is approved at this institution
  API->>API: salt <- random; commitment = keccak(wallet, salt); encrypt metadata (AES-256-GCM, HKDF key)
  API->>IPFS: pin ciphertext (pin metadata has no personal data)
  API-->>R: {cid, holderCommitment, recordId}
  R->>C: registerTranscript(holderCommitment, fileHash, cid)   (signed by the registrar's wallet)
  C-->>I: TranscriptRegistered event
  I->>API: index row; notify student by email
```

## Verification paths

1. **Document check (trust-minimised).** The verifier's browser hashes the PDF and reads `verifyDocument` from the
   chain. No BTCVS server is involved.
2. **QR / record lookup.** `GET /api/public/verify?recordId=` resolves the record (or the QR reference) from the
   index, then **re-reads the chain** and compares: status must be `Active`, `recordId` must equal
   `keccak256(registry, fileHash)`, and the on-chain `cidHash` must equal the hash of the indexed CID. Any mismatch
   gives `INTEGRITY_MISMATCH`; an unreachable chain gives `CHAIN_UNAVAILABLE`. Neither is ever reported as verified.
3. **Consent-based detail access.** Full details (name, programme, courses) are returned only to a viewer holding a
   link the student created (`POST /api/access/share`), revocable at any time. v1 recorded each grant on-chain.

## Authentication and authorisation

Every API request from a logged-in user carries a Privy identity token (ES256 JWT). The backend verifies it and
takes the user's wallet and verified email from its `linked_accounts` claim; identities in request bodies are
ignored. Every route has an explicit policy in `backend/lib/auth.ts`, and the server refuses to start if a route
lacks one. Registrars act only on their own institution's students and registry.

## Configuration

See `backend/.env.example` and `frontend/.env.example`. The backend and frontend must use the same chain id.
