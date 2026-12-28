# Blend remediation: claimant verification site

The site behind `remediation.blend.capital`. A payee of the Blend remediation
proves control of their Stellar address and passes an identity and sanctions
check with Didit.

## What it does

- Looks up whether an address is on the payout list and for how much.
- Has the holder prove control of the address by signing a challenge
  transaction in their wallet. The transaction is never submitted.
- Sends the holder to Didit for the identity check and records the result that
  Didit reports back.

The site moves no funds and holds no payout key.

## Data

Per address the site stores the address, the Didit session ids, the status of
each check and its dates. No name, document or country is stored here. Didit's
result message can carry such details; the server reads the session id from it,
asks Didit for the status and keeps nothing else. The privacy notice on the
site says what is kept, for how long and who receives it.

## Layout

- `web/` — the site (Vite, React), builds to `web/dist`
- `functions/` — Cloudflare Pages Functions, thin wrappers
- `server/` — the logic: challenge, Didit client, webhook, claim states
- `migrations/` — D1 schema (`payees`, `claims`, `claim_sessions`)
- `payouts/payouts.csv` — the payout list the site serves
- `scripts/` — payee import, local test payee
- `test/` — vitest

## Run locally

```sh
npm install
cp .dev.vars.example .dev.vars     # set CHALLENGE_SIGNING_SECRET to a newly generated Stellar secret seed, never a funded wallet's
npm run migrate                    # local D1
npm run import-payees              # loads payouts/payouts.csv
npm run seed-test-payee            # adds a payee whose secret is printed
(cd web && npm install && npm run build)
npm run dev                        # http://127.0.0.1:8788
```

With `DIDIT_MODE=mock` nothing calls Didit: the check is replaced by a local
page with Approve, Decline and Review buttons. Mock mode only works on a
loopback address, or on a host named in `MOCK_ALLOWED_HOSTS`.

| Command | What it does |
|---|---|
| `npm run dev` | `wrangler pages dev web/dist` on port 8788 |
| `npm test` | tests, including a whole claim with signed stand-in webhooks |
| `npm run typecheck` | type-check functions, server and tests |
| `npm run migrate` | apply migrations to the local D1 |
| `npm run import-payees` | load `payouts/payouts.csv` into D1 |
| `npm run seed-test-payee` | local only: a payee you can sign for |

## Configuration

Secrets: `DIDIT_API_KEY`, `DIDIT_WEBHOOK_SECRET`, `DIDIT_WORKFLOW_ID`,
`CHALLENGE_SIGNING_SECRET`.

Config: `DIDIT_MODE` (`mock`, `sandbox`, `live`), `HOME_DOMAIN`, `SITE_URL`,
`SITE_URL_ALIASES`, `NETWORK_PASSPHRASE`, `HORIZON_URL`, `CONTACT_EMAIL`,
`MAX_DECLINED_ATTEMPTS`; locally also `MOCK_ALLOWED_HOSTS`.

Production config is in `wrangler.toml` under `[vars]`; local values are in
`.dev.vars`, which overrides it.

## License

MIT, see `LICENSE`.

## Contact

Questions and security reports: admin@zenithprotocols.com
