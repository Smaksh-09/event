# Eventra

**A concurrency-safe event discovery, ticket booking and event management platform built with React, TypeScript, Express and MongoDB.**

## Try it

- **App:** [eventra-lac.vercel.app](https://eventra-lac.vercel.app)
- **API health:** [event-phi-ashen.vercel.app/api/health](https://event-phi-ashen.vercel.app/api/health)
- **Customer access:** Create an account in the app to explore the customer flow.

### Admin demo access

| Field | Value |
| --- | --- |
| Email | `sam@gmail.com` |
| Password | `123456$12` |

Use this account to explore the administrative event and inventory management workflows. Please use dedicated test events when demonstrating changes.

![Eventra application](client/public/eventra-live.jpg)

## Overview

Event organizers need a reliable way to manage ticket inventory, while attendees need to discover events, reserve tickets and manage their bookings. Eventra brings these workflows together, with particular attention to preventing overselling, duplicate cancellations and inconsistent booking records.

## What you can do

- **As a customer:** register and sign in, browse and filter upcoming events, book tickets, see booking history, and cancel a future booking.
- **As an admin:** create and edit events, add seats, inspect event listings, and delete an event only when it has no confirmed bookings.

## Why the booking flow is interesting

The API treats the database as the authority for price, role, event time, and available seats. A booking is not “check, then decrement”: it conditionally decrements inventory and creates the booking in one MongoDB transaction. If either write fails, both roll back. Concurrent requests therefore cannot reserve the same last seat.

Cancellation conditionally changes a confirmed booking once, then restores its seats in the same transaction. The booking stores its event name/code and purchase-time price. Prices use integer INR paise, with safe-integer checks for totals, so later event edits do not rewrite financial history or introduce floating-point rounding.

Admin access comes from the current database user record. The session is an HttpOnly cookie; admin actions are role-checked on the server. Event deletion is a conditional soft delete requiring no confirmed bookings. Unique indexes protect email and event code; query indexes support event listings and booking history. The serverless API reuses a shared Mongoose connection and initializes model indexes before serving database-backed requests.

## Architecture

```mermaid
flowchart LR
  U[Customer or admin browser] -->|React app| V[Vercel frontend]
  V -->|same-origin /api rewrite| A[Vercel Express API]
  A -->|Mongoose, replica-set transactions| M[(MongoDB Atlas)]
  A -->|HttpOnly session cookie| V
```

The app is a modular monolith: one Express API with `auth`, `events`, and `bookings` modules. MongoDB Atlas must use a replica set because booking and cancellation rely on transactions.

## Stack

- **Frontend:** React 19, TypeScript, Vite, React Router, TanStack Query, React Hook Form, Zod
- **Backend:** Node.js, Express 5, Mongoose, Zod, JWT, bcrypt
- **Database:** MongoDB Atlas
- **Verification:** Vitest, Supertest, Testing Library, replica-set integration tests with `mongodb-memory-server`
- **Hosting:** Vercel for frontend and API; Atlas for persistence

## Repository map

```text
client/                 React app, UI tests, browser flow, Vercel rewrite
server/src/modules/     Auth, event, and booking routes/services/models
server/src/config/      Environment and MongoDB connection/model setup
server/tests/           Unit and API/database integration tests
server/scripts/         Guarded development/demo seed script
plan.md                 Backend behavior and implementation plan
```

## Data and rules

| Model | Relationship and invariant |
| --- | --- |
| `User` | Owns bookings; normalized email is unique. Password hash is excluded from ordinary reads. Roles are `USER` or `ADMIN`. |
| `Event` | Has unique uppercase event code, integer paise price, total and available seats, creator, and optional soft-delete timestamp. Available seats stay between zero and total. |
| `Booking` | References user and event, snapshots event name/code and unit/total price, and moves from `CONFIRMED` to `CANCELLED` once. |

For an active event, available seats equal capacity minus confirmed booking tickets. Booking and cancellation update both sides transactionally. Event deletion is blocked while confirmed bookings exist; booking history retains its purchase snapshot.

## API at a glance

All routes are under `/api`; responses use `{ success, data, meta }` and safe errors include a request ID. Protected routes use the session cookie. Event creation, editing, seat additions, deletion, and admin listings require the current database role to be `ADMIN`.

| Route | Access | Purpose |
| --- | --- | --- |
| `GET /health` | Public | Readiness check; pings MongoDB |
| `POST /auth/register`, `POST /auth/login`, `POST /auth/logout` | Public | Session lifecycle; writes require trusted origin |
| `GET /auth/me` | Signed in | Current public user |
| `GET /events`, `GET /events/search`, `GET /events/:id` | Signed in | Upcoming event discovery and details |
| `POST /events/:id/book` | Signed in | Transactional ticket reservation |
| `GET /bookings/me`, `POST /bookings/:id/cancel` | Signed in / owner | Booking history and one-time cancellation |
| `POST /events`, `PUT /events/:id`, `POST /events/:id/add-seats`, `DELETE /events/:id` | Admin | Event and inventory management |
| `GET /admin/events` | Admin | Admin event listing |

## Run locally

Use Node.js 24 and npm. MongoDB must be a replica set, including for local development.

```powershell
npm install
Copy-Item server/.env.example server/.env.local
Copy-Item client/.env.example client/.env.development.local
```

For macOS/Linux, use `cp server/.env.example server/.env.local` and `cp client/.env.example client/.env.development.local` instead of `Copy-Item`.

Set `MONGODB_URI` in `server/.env.local` to a local or development replica-set URI, `JWT_SECRET` to a random secret of at least 32 bytes, and `CLIENT_ORIGIN=http://localhost:5173`. Keep the frontend setting `VITE_API_BASE_URL=http://localhost:3000/api`. Never put database credentials or the JWT secret in the client environment.

```powershell
npm run dev
```

The client runs at `http://localhost:5173`; the API listens on port `3000`. To create local demo data, point the server only at a dedicated `eventra_dev` or `eventra_demo` database, set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`, then run `npm run seed:admin -w server`. Add `SEED_USER_EMAIL` and `SEED_USER_PASSWORD` and run `npm run seed -w server` to seed customer/event examples. The seed script refuses production mode and non-dedicated database names.

## Tests and TDD

The backend plan calls for Red–Green–Refactor: write a behavior test, confirm the expected failure, implement the smallest change, then refactor with tests green. The repository has API integration cases for concurrent bookings, rollback, cancellation races, authorization, and database readiness, plus UI tests for discovery, forms, sold-out events, and time boundaries.

### Local test results — December 13, 2026

| Suite | Test files passed | Tests passed | Result |
| --- | ---: | ---: | --- |
| Backend (`npm test -w server`) | 6/6 | 21/21 | Pass |
| Frontend (`npm test -w client`) | 1/1 | 10/10 | Pass |
| **Total** | **7/7** | **31/31** | **Pass** |

The backend integration suite verifies that exactly 10 of 20 concurrent one-ticket requests succeed for a ten-seat event, that cancellation restores inventory only once, that failed booking and cancellation operations roll back, and that concurrent administrative and booking operations preserve inventory consistency. It also covers authentication, authorization, event search, time boundaries, booking ownership and database readiness.

Frontend tests cover authentication and admin navigation, registration validation, sold-out and started events, inventory conflict recovery, and empty/error states.

These results were obtained by running the suites directly in my local terminal. An earlier Code0 workspace run was blocked by filesystem permissions affecting MongoDB temporary directories and frontend caches; the subsequent local runs completed successfully. The table reports the two verified test commands only; it does not claim separate E2E, lint, typecheck, build or coverage results.

To reproduce the tests and run additional checks:

```powershell
npm test -w server
npm test -w client
npm run test:e2e -w client
npm run lint -w server
npm run lint -w client
npm run typecheck -w client
npm run build -w client
```

## My AI Usage

I used ChatGPT for requirements analysis and architectural planning, Codex to assist with implementation and testing, and Code0 for late-stage repository review and README preparation.

AI assistance helped accelerate development and explore the transaction and authorization logic. It did not replace verification: I independently executed the backend and frontend test suites in my local terminal, where all 31 tests passed. The earlier restricted Code0 test run illustrates why an assistant's execution environment and reported results must be checked independently.

### Code0 development experience

Code0 was introduced during the final review rather than used as the primary implementation tool. Its review covered the following areas:

| Review area | Code0 assistance | Independent verification / outcome |
| --- | --- | --- |
| Booking consistency | Traced the booking route and transactional service. | The locally executed backend suite passed its concurrent booking and rollback tests. |
| Cancellation consistency | Examined the conditional cancellation and inventory restoration logic. | The local backend suite passed its cancellation and inventory consistency tests. |
| API and documentation | Compared routes, environment examples, deployment rewrite and test descriptions while drafting the README. | I independently reran both test suites and corrected the verification results in the documentation. Other documentation claims remain based on the repository review. |

These are review activities, not claims that Code0 originally implemented the features. Its attempted test execution did not complete in its restricted workspace; the successful results above come from my local terminal.

## Deployment and trade-offs

Vercel serves the frontend and the Express API as separate projects. The client rewrites `/api/*` to the API deployment, keeping browser requests same-origin. Set `VITE_API_BASE_URL=/api` in the frontend deployment. Configure the API with `MONGODB_URI` for a MongoDB Atlas replica set, a high-entropy `JWT_SECRET`, `CLIENT_ORIGIN=https://eventra-lac.vercel.app`, and production `NODE_ENV`. Keep Atlas network access and database permissions limited to the deployment. See [server/.env.example](server/.env.example) and [server/README.md](server/README.md) for operational details.

This is a focused booking system, not a payment platform: it has no payment processing, email delivery, analytics, queues, or distributed rate limiter. Booking requests have no idempotency key, so if a response is interrupted, check booking history before retrying. The auth throttle is per API instance. Replica-set transactions add a real database requirement, but they keep inventory and booking records consistent under failure and concurrency.

## Author

**Smaksh-09** · [GitHub](https://github.com/Smaksh-09).
