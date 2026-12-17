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
  - `get_device_event_history`
  - `get_device_performance_report`
  - `get_device_health_report`
  - `get_geofence_intelligence`
  - `get_maintenance_overview`
  - `get_fleet_alerts`
  - `resolve_location`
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

## Farzam Intelligence 1.1 — operational intelligence

Seven additive, read-only MCP tools based on the supplied OnTime2 OpenAPI 3.0.4 specification. Existing 13 tool names, API keys, OAuth flow and MCP URL remain unchanged. No database migration or new runtime dependency is needed.

| Tool | Modes / source GET endpoints | Input |
| --- | --- | --- |
| get_device_event_history | Event, Command | deviceId, from, to (31 days), kind, pageNumber, pageSize, optional event types |
| get_device_performance_report | DailySummary, Summary, Dashboards/Device/{id}/DailyData | deviceId; mode daily/summary (31 days) or today (no dates); offset/limit |
| get_device_health_report | HourlyReport, AttributeReport | deviceId, from, to; mode hourly (24 hours), attribute (7 days); attribute power/speed/temp |
| get_geofence_intelligence | Geofences, GeofenceSummary, Heatmap | mode list, summary (31 days), heatmap (7 days); deviceId required for history modes; optional geofenceId for summary |
| get_maintenance_overview | Maintenances, Maintenances/Logs | mode due or logs (31 days); optional deviceId; logs accept maintenanceId and date range |
| get_fleet_alerts | Dashboards/User/{authenticatedUserId}/Notifications | category all/alarms/maintenance/system; pageNumber/pageSize |
| resolve_location | App/ReverseGeocode | latitude, longitude |

- Report names in the table are relative to /v1/Reports unless otherwise indicated. All requests use the account-bound transport and the user's upstream permissions. No user ID can be supplied by an LLM for notification access; the service obtains it from userDetails.id during authenticated sign-in. A bounded 15-minute per-account in-memory cache avoids repeated logins. Existing users may need an automatic re-login on first alerts access.
- The date-range limits above are Farzam safety limits, not claims about API retention. ISO 8601 timestamps require a timezone. API results preserve nulls and original units; normalized distanceKm and averageSpeedKmh are added where documented. Fuel values are source reports, not verified sensor readings.
- Local report pagination uses nextOffset; upstream event pages use nextPageNumber. Notification totals and maintenance-log totals are not documented. The response states when counts are unknown. Heatmap counts are point density, not visits. Maximum upstream response size is 4 MiB.
- Operational scalar fields are allowlisted; command credentials, arbitrary nested event/notification attributes, and owner contact details are not intentionally exposed. Free-form user text remains untrusted data.
- Invalid report shapes, permission failures and unsupported attribute values are surfaced rather than invented. Reverse geocode has no documented response schema; only recognized address fields or plain-text addresses are accepted.
- No control, configuration, relay, SMS sending, deletion, or background monitoring is introduced. SignalR is deferred.
- New adapters have automated fixture tests. Actual upstream availability, permissions, report shapes and data values must be confirmed using a connected account.

Examples:

```json
{"deviceId":4,"from":"2026-12-03T00:00:00+03:30","to":"2026-12-04T00:00:00+03:30","mode":"daily"}
```

```json
{"deviceId":4,"from":"2026-12-03T00:00:00+03:30","to":"2026-12-04T00:00:00+03:30","mode":"attribute","attribute":"power"}
```

```json
{"category":"alarms","pageNumber":1,"pageSize":20}
```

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
