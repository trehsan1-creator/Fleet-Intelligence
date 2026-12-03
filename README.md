# Fleet Intelligence

A multi-user fleet intelligence MCP platform for OnTime2 / Radyab Arena.

## MVP scope

- A small Persian, RTL web panel.
- Users connect with their OnTime2 email or mobile number and password.
- The server verifies credentials against OnTime2 and stores the credentials only as authenticated, encrypted ciphertext.
- Access tokens are encrypted at rest and never sent to the browser.
- Token renewal first uses a refresh mechanism only if the upstream API actually provides one. The currently verified integration has returned `tokens.accessToken`; refresh-token support and exact expiry behavior are not yet verified. The initial implementation therefore uses JWT `exp` when present and re-authenticates on upstream HTTP 401, retrying the original request once.
- Each connected OnTime2 account has isolated sessions and data access.
- MCP tools use the connected account belonging to the authenticated Fleet Intelligence session.

## Verified OnTime2 integration facts

- API base URL: `https://api.radyabarena.ir`
- Sign-in: `POST /v1/Auth/SignIn`
- Successful response includes `tokens.accessToken`.
- Login body uses `password`, `useOTP: false`, and either `email` or `phoneNumber`.
- Authenticated API requests use `Authorization: Bearer <accessToken>` and `Accept-Language: fa-IR`.
- A successful devices request has been verified at `GET /v1/Devices?pageNumber=1&pageSize=10`.

## Security requirements

- Never collect OnTime2 passwords in ChatGPT messages, source files, GitHub issues, or logs.
- Encrypt reversible credentials and upstream tokens with AES-256-GCM. Hashing is not sufficient because the service must be able to re-authenticate.
- Keep the encryption key only in the hosting provider's secret environment variables; never store it in PostgreSQL or Git.
- Use opaque, random, HttpOnly, Secure, SameSite=Lax session cookies.
- Store only a hash of the Fleet Intelligence session token in PostgreSQL.
- Never return upstream access tokens or stored credentials to browser code.
- Enforce per-account isolation in every API and MCP tool.
- Redact Authorization headers, passwords, and token response bodies from logs.
- Rate-limit sign-in and protect against repeated authentication failures.

## Initial stack

- Next.js App Router + TypeScript
- PostgreSQL + Prisma
- Render Web Service + Render PostgreSQL
- MCP Streamable HTTP endpoint (subsequent implementation phase)

## Local development

1. Copy `.env.example` to `.env`.
2. Generate a 32-byte base64 encryption key and set `CREDENTIALS_ENCRYPTION_KEY`.
3. Configure `DATABASE_URL`.
4. Run `npm install`.
5. Run `npx prisma migrate dev`.
6. Run `npm run dev`.

Do not deploy until production secrets are configured in Render.
