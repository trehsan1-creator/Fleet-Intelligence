# Fleet Intelligence

A Persian-first, multi-user fleet intelligence platform for OnTime2 / Radyab Arena. It connects a user's OnTime2 account, securely stores the account credentials, and exposes read-only fleet data through a private, per-account MCP connection.

## Current implementation

- Persian RTL account connection panel for an OnTime2 email address or mobile number.
- OnTime2 sign-in via `POST /v1/Auth/SignIn`.
- AES-256-GCM encrypted storage for the OnTime2 identifier, password, and access token.
- HttpOnly browser sessions; only session-token hashes are stored in PostgreSQL.
- Login attempt throttling.
- Per-account access-token renewal: renew shortly before a JWT `exp` when present; otherwise re-authenticate on upstream HTTP 401 and retry once.
- Authenticated device list at `GET /api/fleet/devices`.
- Per-account MCP API key creation, rotation, metadata, and revocation.
- API keys are generated with cryptographic randomness; only SHA-256 hashes and short display prefixes are stored. The raw key is returned once.
- Stateless Streamable HTTP MCP endpoint at `POST /api/mcp`, authenticated with `Authorization: Bearer fi_live_...`.
- Read-only MCP tools:
  - `get_fleet_overview`
  - `list_devices`
  - `search_devices`
  - `get_device_status`
  - `get_device_location`
  - `get_engine_on_stopped_devices`
  - `get_moving_devices`
  - `get_engine_off_devices`
  - `get_disconnected_devices`
  - `get_devices_needing_attention`
  - `get_device_route_history`
  - `get_device_trip_history`
  - `get_device_stop_history`
- A `fleet-operations-briefing` prompt for a Persian operational summary.
- Prisma schema and PostgreSQL migrations.
- GitHub Actions CI for schema validation, type checking, and build.

## Verified OnTime2 API facts

The integration has been manually verified against the upstream service:

- API base URL: `https://api.radyabarena.ir`
- Sign-in: `POST /v1/Auth/SignIn`; successful response includes `tokens.accessToken`.
- Device list: `GET /v1/Devices?pageNumber=1&pageSize=10`; HTTP 200, total count 19 in the verification session.
- Device list fields confirmed: `id`, `name`, `nickname`, `imei`, `lastFixTime`, `lastUpdate`, `status`, and `onlineStatus`.
- Device dashboard: `GET /v1/Dashboards/Device/{deviceId}`; HTTP 200 with `deviceDetail` and `lastPosition`.
- Position fields observed include `fixTime`, `valid`, `outdated`, and `speed`. The MCP tool returns the upstream `lastPosition` object without guessing coordinate field names.
- Authenticated API requests use `Authorization: Bearer <accessToken>` and `Accept-Language: fa-IR`.

### Confirmed status values

Only these numeric status values have been confirmed in the API verification session:

| Code | Upstream status | Persian label |
| --- | --- | --- |
| 1 | EngineOff | موتور خاموش |
| 2 | EngineOnStopped | موتور روشن، خودرو متوقف |
| 3 | EngineOnMoving | در حال حرکت |
| 4 | Disconnected | قطع ارتباط |

Code 2 is included based on the verified OnTime2 status mapping used during API testing. Other values are treated as unknown until verified. Do not infer their meaning from the numeric code.

## Historical movement reports

Based on the supplied OnTime2 OpenAPI 3.0.4 specification (live account verification pending):

| MCP tool | OnTime2 GET endpoint | Required report permission |
| --- | --- | --- |
| get_device_route_history | /v1/Reports/Route | report:route |
| get_device_trip_history | /v1/Reports/Trip | report:trip |
| get_device_stop_history | /v1/Reports/Stop | report:stop |

All accept a numeric device ID and timezone-aware ISO 8601 `from` and `to` timestamps. The route window is limited to 24 hours per call; trips and stops to 31 days. Use smaller windows for lengthy history. Results are ordered by timestamp and returned in bounded pages (default 100, maximum 500); `nextOffset` continues the same report. This is local output pagination, not upstream pagination. Counts and partial-result indicators are explicit. The upstream report is fetched again on each page; recent data may change between calls.

Route history retains documented coordinates, fix time, speed, course, address, ignition, motion, power and adc1 when present. It requests JSON with long-distance filtering and zero-speed reduction disabled, and power included. No additional IO fields, event history or interpolated locations are invented. The route schema does not explicitly define speed units; preserve the raw value. Trip average speed is in knots, distance in meters, and trip/stop duration in milliseconds per the specification.

Example arguments:

```json
{"deviceId":4,"from":"2026-12-03T00:00:00+03:30","to":"2026-12-04T00:00:00+03:30","limit":100}
```

All three tools use the existing account-bound authentication and are read-only. History availability depends on OnTime2 retention and report permissions. No new database migration is required.

## MCP connection setup

1. Sign in to the Fleet Intelligence web panel and connect an OnTime2 account.
2. In the **کلید اختصاصی MCP** section, create an API key.
3. Copy the key immediately. The raw key is displayed only once; it is never stored in plaintext.
4. Connect the private Fleet Intelligence plugin using the Streamable HTTP endpoint:
   `https://fleet-intelligence-kt08.onrender.com/api/mcp`
5. Use the generated API key as the Bearer credential in the plugin's connection settings.

Rotating a key invalidates the previous key. Revoking the key disables MCP access but does not disconnect the OnTime2 browser account. Disconnecting the OnTime2 account removes the linked account and its MCP key.

## MCP data isolation and behavior

- Each request is authenticated against one account's API-key hash.
- The MCP server is constructed for that account only; every upstream request uses that account's encrypted credentials and access token.
- MCP tools are read-only. No vehicle configuration, commands, immobilization, or remote actions are exposed.
- Device-list calls are paginated; summary and status filters fetch up to 1,000 records.
- Location lookup uses only the verified device dashboard endpoint and returns its actual `lastPosition` payload.
- Stale-fix analysis uses the supplied `lastFixTime` and a user-selected threshold; it does not claim that a device is offline unless the upstream status says so.

## Security requirements

- Never collect OnTime2 passwords in ChatGPT messages, source files, GitHub issues, or logs.
- Keep the encryption key only in Render secret environment variables; never store it in PostgreSQL or Git.
- Never return upstream access tokens, stored credentials, or raw API keys after their one-time creation response.
- Store only a cryptographic hash of each MCP API key.
- Enforce per-account isolation in every API and MCP tool.
- Redact Authorization headers, passwords, and token response bodies from logs.
- Keep sign-in rate limiting enabled.
- Use HTTPS in production.

## Initial stack

- Next.js App Router + TypeScript
- PostgreSQL + Prisma
- Render Web Service + Render PostgreSQL
- MCP TypeScript SDK v2 + Streamable HTTP
- Zod v4

## Local development

1. Copy `.env.example` to `.env`.
2. Generate a 32-byte base64 encryption key, e.g. `openssl rand -base64 32`.
3. Configure `DATABASE_URL`.
4. Run `npm install`.
5. Run `npx prisma migrate dev`.
6. Run `npm run dev`.

Do not deploy until production secrets and a persistent PostgreSQL database are configured in Render.
