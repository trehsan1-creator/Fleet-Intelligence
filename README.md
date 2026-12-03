# Fleet Intelligence

A multi-user fleet intelligence platform for OnTime2 / Radyab Arena, with a Persian RTL connection panel and an MCP interface planned as the next phase.

## Current implementation

- Persian RTL login panel for an OnTime2 email address or mobile number.
- OnTime2 sign-in via `POST /v1/Auth/SignIn`.
- Encrypted storage for the OnTime2 identifier, password, and access token.
- AES-256-GCM encryption with a 32-byte key supplied only through the host's secret environment variables.
- Opaque random session cookies marked HttpOnly, SameSite=Lax, and Secure in production; only session-token hashes are stored in PostgreSQL.
- Login attempt throttling.
- Per-account access-token handling: read JWT `exp` when present, renew shortly before expiry, and re-authenticate on upstream HTTP 401 before retrying the original request once.
- A first authenticated devices endpoint at `GET /api/fleet/devices`.
- Prisma schema and initial PostgreSQL migration.
- GitHub Actions CI workflow for schema validation, type checking, and build.

## Verified OnTime2 integration facts

These were verified in the earlier API integration session:

- API base URL: `https://api.radyabarena.ir`
- Sign-in: `POST /v1/Auth/SignIn`
- Successful response includes `tokens.accessToken`.
- Login body uses `password`, `useOTP: false`, and either `email` or `phoneNumber`.
- Authenticated API requests use `Authorization: Bearer <accessToken>` and `Accept-Language: fa-IR`.
- `GET /v1/Devices?pageNumber=1&pageSize=10` returned HTTP 200.

## Token renewal behavior

Refresh-token support and the exact expiry behavior of the upstream API have not yet been verified. The implementation therefore does not invent a refresh endpoint:

1. If the access token is a JWT with an `exp` claim, renew it 60 seconds before that time.
2. If no expiry claim is available, keep using the token until OnTime2 returns HTTP 401.
3. On HTTP 401, sign in again using the encrypted saved credentials, store the new access token encrypted, and retry the original request once.
4. If re-authentication fails (for example, the user changed their OnTime2 password), the user must reconnect from the panel with the new password.

Renewal is request-driven: an idle account is re-authenticated before its next API request, not by continuously polling OnTime2 in the background.

## Security requirements

- Never collect OnTime2 passwords in ChatGPT messages, source files, GitHub issues, or logs.
- Encrypt reversible credentials and upstream tokens with AES-256-GCM. Hashing is not sufficient because the service must be able to re-authenticate.
- Keep the encryption key only in hosting-provider secret environment variables; never store it in PostgreSQL or Git.
- Never return upstream access tokens or stored credentials to browser code.
- Enforce per-account isolation in every API and MCP tool.
- Redact Authorization headers, passwords, and token response bodies from logs.
- Keep sign-in rate limiting enabled.
- Use HTTPS in production.

## Initial stack

- Next.js App Router + TypeScript
- PostgreSQL + Prisma
- Render Web Service + Render PostgreSQL
- MCP Streamable HTTP endpoint (next implementation phase)

## Local development

1. Copy `.env.example` to `.env`.
2. Generate a 32-byte base64 encryption key, e.g. `openssl rand -base64 32`.
3. Configure `DATABASE_URL`.
4. Run `npm install`.
5. Run `npx prisma migrate dev`.
6. Run `npm run dev`.

Do not deploy until production secrets and a persistent PostgreSQL database are configured in Render.
