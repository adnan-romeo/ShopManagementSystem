# Shop Ledger

## Run locally with PostgreSQL

1. Install PostgreSQL and create an empty database named `shop_ledger` (for example, run `createdb -U postgres shop_ledger`).
2. Copy `.env.example` to `.env` with `Copy-Item .env.example .env`, then set `DATABASE_URL` to your PostgreSQL username, password, host, and database. Set a strong `SHOP_LEDGER_ADMIN_PASSWORD` too.
3. Run `npm install`, then `npm start`.
4. Open `http://localhost:3000`.

The server creates or updates the required tables and initial admin account at startup. Sign in with `SHOP_LEDGER_ADMIN_USER` and `SHOP_LEDGER_ADMIN_PASSWORD`. Changing the configured admin password updates that account at startup; password changes made in the app remain in effect until the environment password is changed. Admin and field-manager API requests use separate PostgreSQL-backed sessions; the `#field` order-request page reads its product catalog from a limited public endpoint.

The database connection is configured through `DATABASE_URL`; use the same setting with your VPS PostgreSQL connection when deploying. Do not commit `.env` or expose the database directly to the public internet.

Admins can create, activate, and deactivate field-manager accounts from the **Field Managers** page. Give each manager their ID and password; they sign in at the shared app link with `#field`. Order history and request status are stored in PostgreSQL and tied to the signed-in manager.

If a retailer accepts fewer items than an approved request, open **Invoices → Sales → Return items** on the invoice and enter only the quantities physically received back. Saving creates a linked credit note and stock movement, reduces the invoice's net sales and customer receivable, and adjusts report profit in the return period. If the customer has already paid, record any cash refunded; any remaining overpayment is shown as customer credit in **Accounts** and applied automatically to their next invoice. Returns cannot exceed the invoiced quantity minus previous returns.

Use **Download** on an invoice to save it as a PDF in the desktop app. In a web browser, the print dialog opens; choose **Save as PDF**.

## Windows desktop app

The Electron desktop app opens the deployed Shop Ledger site at `https://shopmanagementsystem-r6yo.onrender.com` and continues to use the existing cloud database and sign-in. It does not store a separate local copy of shop data. For local development, set `SHOP_LEDGER_URL=http://localhost:3000` before launching.
The desktop app clears its saved sign-in cookie when it starts, so each new launch requires signing in again.

1. Install dependencies with `npm install`.
2. Run `npm run desktop` to launch the desktop window.
3. Use `npm run desktop:dist` on Windows to build the **Maya Traders V2.0** installer in `dist`.

When closing, choose **Download backup & exit** to create the same password-encrypted backup as the web app, save it to a chosen location, and exit. If the backup is canceled or cannot be saved, the app stays open. **Exit without backup** remains available.

Use **Refresh app** in the sidebar, **F5**, or **Ctrl+R** (**Cmd+R** on macOS) to reload the desktop app while bypassing the cached site content.
