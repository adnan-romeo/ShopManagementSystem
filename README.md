# Shop Ledger

## Run locally with PostgreSQL

1. Install PostgreSQL and create an empty database named `shop_ledger` (for example, run `createdb -U postgres shop_ledger`).
2. Copy `.env.example` to `.env` with `Copy-Item .env.example .env`, then set `DATABASE_URL` to your PostgreSQL username, password, host, and database. Set a strong `SHOP_LEDGER_ADMIN_PASSWORD` too.
3. Run `npm install`, then `npm start`.
4. Open `http://localhost:3000`.

The server creates the required tables and initial admin account at startup. Sign in with `SHOP_LEDGER_ADMIN_USER` and `SHOP_LEDGER_ADMIN_PASSWORD`. Changing the configured admin password updates that account at startup; password changes made in the app remain in effect until the environment password is changed. Admin API requests use PostgreSQL-backed sessions, while the `#field` order-request page uses a limited public catalog endpoint.

The database connection is configured through `DATABASE_URL`; use the same setting with your VPS PostgreSQL connection when deploying. Do not commit `.env` or expose the database directly to the public internet.
