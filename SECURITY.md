# Security policy

BTCVS is a research prototype. It has not had an external audit. The threat model, trust assumptions and known
limitations are in [`docs/SECURITY.md`](docs/SECURITY.md).

## Supported versions

| Version | Supported |
| --- | --- |
| 2.x | Yes |
| 1.x (Ethereum Sepolia deployment) | No; superseded by v2 |

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub:
**Security → Report a vulnerability** on this repository (private vulnerability reporting).
Do not open a public issue, pull request or discussion for a suspected vulnerability.

Include, where you can:

- the affected component (`src/` contracts, `backend/`, `frontend/`, `mcp/`) and commit or version;
- steps to reproduce or a proof of concept;
- the impact you expect (for example: forged or hidden revocation, access to another holder's metadata,
  authentication bypass).

We aim to acknowledge a report within 5 working days and to agree a disclosure date with you once a fix is
available. Please do not access or modify data that is not yours, and do not test against deployments you do
not control.

## Scope

In scope: the contracts in `src/`, the backend API and indexer, the frontend, the MCP server, deployment scripts
and CI configuration in this repository.

Out of scope: third-party services (Privy, Pinata, RPC providers, hosting platforms) and vulnerabilities in
dependencies that are already publicly known (please still tell us if one is exploitable in BTCVS).
