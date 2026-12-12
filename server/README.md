# Eventra API

The API runs as an Express app on Node.js. Development and deployed environments need a MongoDB replica set because booking and cancellation use transactions.

## Run locally

From the repository root, use Node.js 24 and run:

```powershell
npm ci
Copy-Item server/.env.example server/.env
npm run dev -w server
```

Fill in `server/.env` before starting. Set `MONGODB_URI` to the development replica-set URI, `JWT_SECRET` to a value generated from at least 32 random bytes, and `CLIENT_ORIGIN` to the exact trusted origin without a trailing slash. To generate a secret, run `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. The default port is 3000. `npm start -w server` starts the same local listener without watching for edits.

```powershell
curl.exe -i http://localhost:3000/api/health
npm test -w server
npm run lint -w server
npm run format:check -w server
```

`test:unit` and `test:integration` can also run separately. Integration tests start isolated MongoDB replica sets and may download a MongoDB binary on the first run. They use generated test databases and preserve indexes between tests.

## Deploy the API

Set the Vercel project root to `server`, select the Express framework and Node.js 24, and use [`.env.production.example`](.env.production.example) as a reference for the project's Production environment variables. Generate a separate production JWT secret. The app uses the CommonJS export in `index.js` and requires no compilation step. The Atlas user needs permission to manage the app's collections and indexes and read and write data in its own database. Configure Atlas network access for the deployment and use distinct databases and credentials for development and production.

Visit `/api/health` after deploying. A `200` confirms MongoDB answered a ping. A `503` with `CONFIGURATION_INVALID` means required settings need attention. A `503` with `DATABASE_UNAVAILABLE` means the API could not connect to or ping MongoDB.

Sessions use a 24-hour HttpOnly cookie, marked Secure in production. Keep the default `COOKIE_CROSS_SITE=false` for a same-site deployment. For a cross-site production deployment, set `COOKIE_CROSS_SITE=true` and send credentialed requests from the configured origin. Mutations, including login and registration, require an exact `Origin` match. API clients such as curl must send that header explicitly.

## Seed a development or demo database

Set `NODE_ENV=development` and target a dedicated database named `eventra_dev` or `eventra_demo`, optionally followed by an underscore and a lowercase alphanumeric suffix. Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`, then run `npm run seed:admin -w server` to provision only the administrator. Set `SEED_USER_EMAIL` and `SEED_USER_PASSWORD` as well to run `npm run seed -w server` for demo accounts and events. Existing accounts and event inventory are preserved. A seed account with a different role is rejected.

## API conventions

- Routes and permissions are listed in the [backend plan](../plan.md). Success uses `{ success, data, meta }` and errors use `{ success, error, requestId }`. Event deletion returns `200` with `{ id, deleted: true }`.
- Event listings default to `sort=startsAt` and support `sort=-startsAt`. The default page size is 20, the maximum is 50, and the maximum page is 10,000. Capacity is limited to 1,000,000 tickets per event. Ticket prices use integer INR paise.
- Access to another user's booking returns `403`. Booking or cancelling an event at or after its start time returns `409`. Admin updates and seat additions require a future event. Deletion requires zero confirmed bookings.
- Booking requests do not have idempotency keys. If a response is interrupted, check booking history before retrying. Authentication throttling is per API instance. Analytics is outside the core delivery.
