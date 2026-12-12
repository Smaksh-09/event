# Eventra Backend Build Plan

## Purpose and scope

This file is the implementation manual for the Eventra backend in `server/`. It covers the REST API, MongoDB persistence, authentication, authorization, event administration, booking and cancellation rules, tests, operational configuration, and backend deployment readiness. It does not plan or implement the React frontend.

Treat the engineering spec as the source of product and architecture requirements. Where it describes frontend, UI, screenshots, or frontend testing, those are outside this plan. Do not treat aspirational targets or proposed optional features as completed requirements. Keep the initial backend as a modular monolith: one Express application and MongoDB Atlas, without Docker, queues, microservices, real payments, email, or WebSockets.

### Explicit exclusions

- This plan covers backend behavior only. React screens, UI styling, browser automation, and frontend deployment are excluded.
- Do not add Docker, queues, microservices, real payment processing, email delivery, WebSockets, or analytics in the core delivery. Analytics remains optional and deferred until core flows and tests pass.
- Do not implement idempotency keys, advanced/distributed rate-limiting infrastructure, a repository abstraction layer, or elaborate seed-script test suites. Use the installed `express-rate-limit` only for a straightforward in-process limit on sensitive auth routes if appropriate; it is not a distributed security guarantee.
- Keep tests focused on application behavior. Do not add tests for app-import side effects, logger internals, or extensive seed-script edge cases. Basic seed correctness and production safeguards still matter, but do not let them delay core flows.
- Do not expose secrets, token contents, password hashes, internal database errors, or stack traces in API responses or logs.

## Mandatory development method: TDD

Use Red–Green–Refactor for every behavior, including configuration, validation, security, and failure paths:

1. **Red:** add one focused test expressing an acceptance criterion; run it and confirm it fails for the expected reason. A test that fails to compile or fails during setup does not establish the behavior.
2. **Green:** implement the smallest correct change; rerun the focused test, then the affected test suite.
3. **Refactor:** improve structure without changing behavior; rerun the same tests. Keep refactors behavior-preserving.
4. Review the diff and test output before moving to the next behavior. Preserve honest Red/Green/Refactor history; never fabricate a failing test, test result, or commit.

Do not batch a large feature implementation before writing its tests. Add tests for relevant negative cases and authorization boundaries alongside the happy path. Do not add tests that merely mirror implementation details. Use an injected clock for time rules, not sleeps. If a test exposes a spec ambiguity, record the decision and keep the API behavior consistent.

## Backend architecture and boundaries

- Node.js LTS, Express, MongoDB Atlas, Mongoose, dotenv, cors, helmet, express-rate-limit, bcryptjs, jsonwebtoken, Zod, cookie-parser, pino, and pino-http are the installed runtime baseline. Use TypeScript if converting the existing CommonJS JavaScript starter remains practical; keep the lockfile committed.
- Keep app construction separate from local listener startup so Supertest can exercise routes without binding a port. Do not add a standalone test asserting import side effects.
- Organize by modules (`auth`, `events`, `bookings`, optional `analytics`). Route/controller code handles HTTP concerns; services enforce business rules; schemas validate input; models define persistence and indexes.
- Central middleware handles request IDs, authentication, role checks, validation, not-found responses, and consistent errors. Controllers must not contain transaction logic.
- The API is authoritative for identity, role, event time, price, and inventory. Derive user ID and role from a verified token and current user record; never accept them, totals, or prices as trusted client input.
- Use UTC instants for event times and a server-side clock. Represent INR as integer paise (`ticketPriceMinor`); compute totals with safe-integer checks.
- Use structured logs without credentials, JWTs, password hashes, or sensitive request bodies. Return stable error codes/messages and a request ID, never stack traces or database internals.

## Target server layout

```text
server/
  src/
    app.ts
    server.ts
    config/
      env.ts
      database.ts
    middleware/
      authenticate.ts
      authorize.ts
      validate.ts
      request-context.ts
      error-handler.ts
    modules/
      auth/{model,schema,service,controller,routes}.ts
      events/{model,schema,service,controller,routes}.ts
      bookings/{model,schema,service,controller,routes}.ts
      analytics/                         # optional, after core behavior
    lib/{errors,logger,clock,money}.ts
  tests/
    setup/
    fixtures/
    unit/
    integration/
  scripts/seed.ts
  .env.example
  package.json
  tsconfig.json
```

Keep abstractions small. Use Mongoose models and focused service functions; do not introduce a repository abstraction layer or dependency-injection framework. A small injectable clock is enough for deterministic date rules. Export the Express app so Supertest can exercise routes without binding a port.

## Data model and invariants

### User

- Fields: normalized lowercase `email` (unique index), `name`, `passwordHash`, role `USER|ADMIN`, timestamps.
- Never serialize `passwordHash`; explicitly map public response objects. Registration always assigns `USER`; admin accounts are created only by a controlled seed/script.
- Bound password length and account for bcrypt's byte limit. Use a generic login failure response to avoid revealing whether an email exists.

### Event

- Fields: normalized uppercase unique `eventCode`, `name`, `venue`, `category`, UTC `startsAt`, nonnegative integer `ticketPriceMinor`, integer `totalSeats` and `availableSeats`, `createdBy`, optional description/image URL, nullable `deletedAt`, timestamps, and a concurrency/version field if needed.
- Enforce `0 <= availableSeats <= totalSeats`. On creation, initialize available seats to total seats. A sold-out event remains visible in normal event listings.
- Use a unique event-code index; catch Mongo duplicate-key errors and translate them to a stable conflict response. Index declarations are not runtime validators; ensure indexes are built before serving requests.

### Booking

- Fields: `userId`, `eventId`, positive whole-number `tickets`, `unitPriceMinor`, `totalPriceMinor`, currency `INR`, `bookedAt`, status `CONFIRMED|CANCELLED`, and nullable `cancelledAt`. Optional event name/code snapshots can preserve history after event edits/deletion.
- Store the purchase price and total as snapshots. Never recompute historical booking amounts from the current event price.
- Key invariant for active events: `availableSeats = totalSeats - sum(confirmed booking tickets)`. A cancellation changes status and restores inventory exactly once.

### Indexes

- Unique: `users.email`, `events.eventCode`.
- Events: `{deletedAt: 1, startsAt: 1, _id: 1}`; add category/price indexes only when query patterns justify them.
- Bookings: `{userId: 1, bookedAt: -1, _id: -1}` and `{eventId: 1, status: 1}`.
- Test index creation and duplicate handling explicitly. Avoid broad indexing without query evidence.

## API contract to implement

Base path `/api`; JSON responses; validate all path IDs, query parameters, and request bodies. Unknown write fields should be rejected. Protected endpoints require a valid token; admin endpoints additionally require the current database role to be `ADMIN`.

### JWT contract

- On successful registration or login, sign a JWT using `jsonwebtoken`, `JWT_SECRET`, the explicitly allowed `HS256` algorithm, `sub` set to the user's stable ID, `iat`/`exp`, and a purpose claim such as `eventra-access`. Configure a finite access-token lifetime (for example, 1 day); never put passwords, hashes, or other sensitive data in claims. A role claim is unnecessary and must never be trusted for authorization.
- Require `JWT_SECRET` to be a high-entropy secret (at least 32 random bytes in production) and fail startup if missing or too weak. Keep it in environment configuration only. Never authenticate using an unverified decode operation.
- Use an HttpOnly JWT cookie named `eventra_token`: `httpOnly: true`, `secure: true` in production, `sameSite: 'lax'`, `path: '/api'`, and `maxAge` matching token expiry. Parse it with `cookie-parser`; clear it with matching path/options if a logout endpoint is added. Do not store tokens in localStorage or expose the cookie value in JSON. If deployment requires cross-site cookies, configure `SameSite=None; Secure` and explicit credentialed CORS origins; never use wildcard origins with credentials. Protect cookie-authenticated mutations against CSRF with SameSite and an Origin check.
- Authentication middleware verifies cookie signature, fixed algorithm, expiry, and purpose, then loads the user from MongoDB and uses that record's current role. Reject missing, malformed, expired, wrong-purpose, or invalid-signature tokens with the same 401 error contract; deleted users are also unauthorized. Never log tokens or cookies.
- Responses from register and login include an explicit public user DTO (`id`, `name`, `email`, `role`), never a model document or `passwordHash`. `GET /auth/me` returns only that DTO. Do not include the JWT in response JSON.

### Response envelopes

- Every successful response uses `{ "success": true, "data": {}, "meta": {} }`. `data` contains the resource or collection. `meta` is `{}` for a single resource or mutation; collection metadata contains `{ "page": <number>, "limit": <number>, "total": <number>, "totalPages": <number> }`. Do not omit either top-level key.
- Registration and login return 201 and 200 respectively with public user data; set the JWT cookie and do not return the token in JSON. Booking creation returns 201; booking data contains its ID, event ID, ticket count, purchase-time unit and total prices in minor units, currency, status, and booking timestamp, but no internal fields.
- Cancellation returns 200 with the booking in `data`, reflecting `CANCELLED` and `cancelledAt`; `meta` is `{}`. Repeating a cancellation, cancellation after event start, or a competing cancellation that loses the conditional transition returns 409 and must not restore inventory again.
- Every error uses `{ "success": false, "error": { "code": <stable-code>, "message": <safe-message> }, "requestId": "req_123" }`. Put `requestId` at the top level, not inside `error`. Validation details may identify invalid field names but must not echo secrets or raw credentials. Use the status map below consistently.
- `/health` uses the success envelope with a small readiness DTO; return 503 and the error envelope when required dependencies are unavailable, without exposing connection strings or configuration.

| Method and path | Access | Behavior |
|---|---|---|
| `POST /auth/register` | Public | Validate name/email/password, force role `USER`, create account, return 201 and authentication result. |
| `POST /auth/login` | Public | Verify credentials; return generic 401 on failure. |
| `POST /auth/logout` | Public, trusted origin | Clear the session cookie and return `{ signedOut: true }`. |
| `GET /auth/me` | Protected | Return the current public account. |
| `GET /events` | Protected | List upcoming, non-deleted events with bounded pagination and deterministic sort. |
| `GET /events/search` | Protected | Combine name, venue, category, date range, and price range filters; paginate and sort. Register before `/:id`. |
| `GET /events/:id` | Protected | Return one non-deleted event. |
| `POST /events` | Admin | Create validated future event with unique code and positive capacity. |
| `PUT /events/:id` | Admin | Update allowed metadata under the event edit policy; no direct capacity/availability writes. |
| `DELETE /events/:id` | Admin | Soft-delete only when there are no confirmed bookings; preserve history. |
| `POST /events/:id/add-seats` | Admin | Atomically add a positive whole-number seat count to total and available inventory. |
| `POST /events/:id/book` | Protected | Reserve a positive whole-number quantity transactionally. |
| `GET /bookings/me` | Protected | List only the current user's bookings, including cancelled history. |
| `POST /bookings/:id/cancel` | Owner | Cancel own confirmed future booking, restoring seats exactly once. |
| `GET /admin/events` | Admin | List all non-deleted events, including past events. |
| `GET /health` | Public | Report readiness without exposing configuration; use 503 when dependencies are unavailable. |

Analytics (`GET /admin/analytics`) is optional and should be deferred until core flows and tests pass.

### Request/query rules

- Pagination: `page >= 1`, `limit` defaults to a documented value and is bounded to 50; deterministic ordering includes `_id` as a tie-breaker. Return `data` and pagination `meta` consistently.
- Search fields are combined with AND. Escape literal text before case-insensitive matching; bound string lengths and never pass raw client regex or Mongo operators through to queries.
- Validate date ranges, offsets, and `from <= to`; validate price ranges and `min <= max`. Whitelist sort choices.
- Reject malformed ObjectIds as 400. Return 404 for missing/deleted resources. Use consistent 403 or 404 ownership behavior and document the choice.
- Suggested status map: 400 malformed input; 401 invalid/missing/expired auth; 403 denied role/ownership (or consistently conceal ownership with 404); 404 unknown resource; 409 duplicates, unavailable inventory, already-cancelled or prohibited mutation; 503 database unavailable; 500 unexpected failures.

## Build sequence with TDD gates

### 1. Inspect and establish the backend baseline

- Inspect current `server/index.js`, workspace configuration, and repository conventions before replacing or moving files.
- Add TypeScript config/build tooling only if converting the existing CommonJS JavaScript starter is practical; add dev scripts, lint scripts, and a test runner using one minimal slice at a time.
- Separate app creation from listener startup. Add environment parsing with a safe `.env.example`; fail startup clearly for missing/invalid required values.
- **Red:** test invalid environment is rejected with a clear startup error. **Green:** implement the split and config validation. **Refactor:** simplify startup boundaries and re-run tests. No test is needed for import side effects.
- Define `MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN`, `PORT`, and `NODE_ENV` as appropriate; add issuer/audience only if JWT verification consistently uses them. Never put real secrets in the repo.

### 2. Test infrastructure and database lifecycle

- Configure Vitest and Supertest. Use `mongodb-memory-server` replica-set mode for transaction integration tests, or a dedicated isolated Atlas test DB if local test binaries are unavailable.
- Add straightforward setup/teardown, fixture helpers, deterministic clock injection, index initialization, and a guard that refuses to clear a production database.
- Never share one mutable test DB across concurrently running suites. Do not use Docker for tests.
- **Red:** verify database cleanup refuses a non-test DB. **Green:** implement isolated setup and teardown. **Refactor:** keep fixtures concise and ensure teardown runs after failures. Do not build an extensive seed-script test suite.

### 3. Shared errors, validation, and HTTP behavior

- Define domain errors with stable codes and status mapping; add request ID and centralized error middleware implementing the exact response envelopes above.
- Add Zod-based body, query, and parameter validation middleware that rejects unknown write fields.
- Add `/health` readiness behavior and structured request logging with secret redaction.
- **Red:** test malformed JSON/IDs, unknown fields, missing route, request ID in the exact error envelope, generic 500 response, and database-unavailable readiness. **Green:** implement middleware. **Refactor:** consolidate duplicated response/error mapping. Test logging through request behavior only; do not test logger internals.

### 4. Authentication and role enforcement

- Implement User model, normalized unique email, password hashing, login verification, JWT creation/verification, and public user mapping.
- Middleware should verify a fixed algorithm and expiry, then load the current user/role from the database. Do not trust a stale role claim alone.
- Registration must force `USER`, even if a role field is supplied; preferably reject unknown fields. Keep admin provisioning in a guarded seed script, never public registration.
- **Red:** cover registration/login success, duplicate email, malformed data, wrong password, generic auth failure, missing/invalid/expired token, password hash non-disclosure, role injection, and role changes reflected by authorization. **Green:** implement auth and guards. **Refactor:** separate password/token helpers and keep public DTO mapping explicit.
- Apply request size limits, Helmet, exact CORS allowlist, and TLS expectations for deployment. A simple in-process `express-rate-limit` rule may protect login/register endpoints; keep it basic and do not build or claim distributed rate-limiting infrastructure.

### 5. Events and search

- Implement event schema and indexes, admin create/list/update/soft-delete/add-seats, protected detail/list/search.
- Creation requires valid fields, a future start, nonnegative price, positive initial seats, and normalized unique code. Search returns upcoming active events; admin listing may include past events.
- Updates use an explicit allowlist. Do not permit direct changes to `availableSeats` or `totalSeats`. Use the policy below to prevent destructive changes once confirmed bookings exist.
- **Red:** test field validation, duplicate code on both create and update, malformed IDs, upcoming/deleted filtering, sold-out visibility, combined filters, escaping/literal search, bounds, pagination, deterministic sort, permission denials, and add-seat validation. **Green:** implement. **Refactor:** make query construction and mapping readable without weakening validation.

### 6. Atomic booking

- Validate ticket quantity as a positive safe integer. Read identity from auth, never from request body.
- In a MongoDB transaction: conditionally decrement seats only for a non-deleted future event with sufficient inventory; derive unit price from the event; compute a safe total; insert the booking snapshot; commit before responding.
- All transaction operations use the same session. Do not run transaction operations in parallel, perform external side effects in retryable callbacks, or use read-then-unconditional-write inventory logic.
- A failed booking insert must roll back the decrement. Classify missing, started, and insufficient-inventory cases consistently without exposing internal details.
- **Red:** test success/persisted fields/decrement, invalid quantities (zero, negative, fractional, string, absent, excessive), missing/deleted/started event, exact remaining quantity, snapshot price, rollback after insert failure, and simultaneous requests against finite seats. Include the spec's contention case: 20 concurrent one-seat requests for 10 seats should yield exactly 10 successes, 10 conflicts, zero remaining seats, 10 confirmed bookings, and no unexpected 500s. **Green:** implement transactional service. **Refactor:** isolate transaction orchestration and verify no business rule moved into controllers.
- Treat transaction retry behavior as driver-managed where supported; ensure callback logic is retry-safe. Do not perform external side effects in a retryable callback. Do not implement idempotency keys in this version.

### 7. Cancellation and booking history

- List bookings by authenticated `userId` only, with bounded pagination and stable order.
- Cancel in one MongoDB transaction, in this explicit order:
  1. Start the transaction and read the booking in-session. Validate it exists, belongs to the authenticated user, and is `CONFIRMED`; read its event and verify `startsAt > now`.
  2. Conditionally update the booking using `{ _id, userId, status: 'CONFIRMED' }`, setting `status: 'CANCELLED'` and `cancelledAt: now`. Require exactly one matched/modified document; otherwise throw a conflict so the transaction rolls back.
  3. Restore seats with an in-session conditional event update matching `{ _id: eventId, startsAt: { $gt: now } }` and incrementing `availableSeats` by the booking ticket count. Require exactly one matched document; if the event has started or disappeared, throw a conflict and roll back the status change.
  4. Commit only after both conditional writes succeed. If validation, either write, or commit fails, abort/roll back; return 200 only after commit.
- Concurrent cancels may both initially read `CONFIRMED`, but only one conditional status transition can commit. The other transaction must retry/re-read or fail its conditional update and return 409; it must never increment seats. Since the winning status change and inventory increment commit atomically, there can be no committed cancelled booking without restoration or duplicate restoration.
- **Red:** cover own booking, another user's booking, missing booking, repeated cancellation, cancellation at/after start, two concurrent cancels (one 200, one 409, exactly one restoration), rollback when the event update fails, and cancelled history. **Green:** implement. **Refactor:** keep the ordered transaction easy to audit while retaining conditional writes.

### 8. Race-safe admin mutations

- Add seats with one guarded atomic update of both total and available seats; validate positive bounded count and safe resulting values.
- Delete is soft and rejected when confirmed bookings exist. The check and event write must be race-safe against booking; booking and delete must contend through a transaction or equivalent conditional write on the same event document.
- Restrict editing code/start/venue after confirmed bookings exist (or adopt another explicit safe policy); ensure concurrent booking cannot bypass the restriction. Price edits affect future bookings only.
- **Red:** test concurrent add-seats/book, delete with confirmed bookings, delete-vs-book race, metadata policy, and invalid capacity overflow. **Green:** implement transactional/conditional updates. **Refactor:** document and simplify policy checks while preserving write conflicts.

### 9. Seed and operational readiness

- Create a small repeatable seed path for realistic demo events and accounts, with a dedicated admin provisioning path. Do not run destructive seed behavior against production; extensive seed-specific tests are out of scope.
- Implement connection reuse suitable for warm serverless instances: cache a connection promise, clear rejected promises, bound pool size, and do not disconnect after each request.
- Keep development, test, and production databases separate. Configure least privilege and TLS for Atlas. Keep secrets in environment configuration, never source code or client bundles.
- Test local startup and production entrypoint behavior early. For Vercel, export the Express app using a supported function entry and keep local listener separate; verify actual deployment routing. Render is an acceptable hosting fallback without changing the API contract. Do not add Docker.
- **Red:** test production DB guard and connection failure behavior. **Green:** implement. **Refactor:** reduce startup coupling and ensure operational errors remain actionable but secret-free. Do not add app-import-side-effect or seed-script test suites.

### 10. Final backend verification and handoff

- Run fresh install from lockfile, typecheck, lint, unit tests, integration tests, and production build. Record actual command output and any skipped tests; do not fabricate coverage or results.
- Smoke-test registration/login, protected routes, admin denial, event search, booking, inventory decrement, cancellation, and inventory restoration against the chosen deployment/test database.
- Verify readiness response, CORS/proxy behavior, environment validation, transaction support, pagination bounds, and no secret leakage in logs or responses.
- Document only actual backend run/test/seed/configuration commands and known limitations in the project's documentation. Keep deployment credentials and real demo passwords out of source control.

## Backend acceptance checklist

- [ ] API app can be exercised by Supertest without binding a port; no separate import-side-effect test is required.
- [ ] Environment is validated before serving; secrets are never committed or logged.
- [ ] Registration cannot create an admin; passwords are hashed; protected routes verify identity and current role.
- [ ] Event code/email uniqueness is enforced by indexes and handled as a clear conflict.
- [ ] Search filters combine correctly, are bounded and safe, and results paginate deterministically.
- [ ] Booking and cancellation are transactional and preserve inventory invariants under failure and concurrency.
- [ ] Booking records preserve price-at-purchase and user ownership; clients cannot choose price, user, or status.
- [ ] Admin mutations are authorized and race-safe; capacity cannot drift through direct writes.
- [ ] Core behavior was developed Red–Green–Refactor with actual test executions; tests stay focused on behavior rather than logger internals, import mechanics, or extensive seed edge cases.
- [ ] Integration tests use transaction-capable MongoDB semantics and isolated test data.
- [ ] Health/readiness and deployment entrypoint work in the selected hosting environment.
- [ ] Actual test commands, results, and known limitations are recorded honestly.
