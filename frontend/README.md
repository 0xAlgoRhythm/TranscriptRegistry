# BTCVS frontend

Next.js 16 (App Router) app for registrars, students, verifiers and platform admins. Wallet and login via Privy;
contract reads and writes via wagmi/viem against the v2 contracts; all other data through the backend API.

## Run locally

```bash
cp .env.example .env.local     # every variable is documented there; placeholders only
pnpm install
pnpm dev                       # http://localhost:3000
```

The backend must be running (see the root `README.md`). Leave `NEXT_PUBLIC_API_URL` empty to call it through the
Next.js `/api` rewrite, whose target is `BACKEND_URL`.

## Checks

```bash
npx tsc --noEmit
pnpm run lint
pnpm run build
```

## Contract ABIs

`lib/contracts/abis.ts` is generated from the compiled contracts. After any change in `src/`, run
`python3 scripts/gen-frontend-abis.py` from the repository root.

## Internationalisation

Locales are handled by `next-intl` (`i18n/`, `messages/`). `scripts/extract.mjs` and `scripts/inject-t.mjs` are the
codemods used to move hard-coded strings into the message catalogues.
