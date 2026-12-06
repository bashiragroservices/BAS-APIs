# Bashir Agro — Production Backend

Commercial ERP backend for **Bashir Agro**, engineered by **Code Envision Technologies** (`Hamid Saifullah`).  
Supports two independent business divisions in a Modular Monolith architecture:

- **Agriculture Store**: Products, store stock ledger, supplier purchases, store sales, supplier & customer Khata, receipts & payments.
- **Aarat Commodity Trading**: Farmers, commodities, weighbridge weight conversions & deductions, farmer commodity purchases, commodity stock ledger, wholesale commodity sales, farmer Khata, and Aarat receivables. 

---

## Technology Stack

- **Runtime & Language**: Node.js 24, TypeScript 6 (strict mode, ESM, `NodeNext`)
- **Framework**: Express 5 (`cors`, `helmet`, `cookie-parser`, `express-rate-limit`)
- **Database & ORM**: Supabase PostgreSQL (`pg`) + Drizzle ORM & Drizzle Kit
- **Validation & Money**: Zod 4 + `decimal.js` + PostgreSQL `NUMERIC`
- **Auth**: Custom JWT access tokens + hashed rotating refresh tokens in HttpOnly cookies (`bcryptjs`)
- **Storage & Observability**: Cloudflare R2 (private buckets via AWS S3 SDK presigned URLs), Pino structured JSON logging, Sentry error tracking
- **Testing**: Vitest + Supertest

---

## Installation

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

Update `.env` with your PostgreSQL (`DATABASE_URL` and `DATABASE_DIRECT_URL`), JWT secret, CORS origin, and optional R2 / Sentry credentials.

---

## Commands

| Command | Description |
|---|---|
| `npm run dev` | Start development server with `tsx watch` |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm run lint` | Run ESLint across `src/` |
| `npm run build` | Compile TypeScript (`dist/`) |
| `npm start` | Start compiled production server (`node dist/server.js`) |
| `npm test` | Run Vitest unit & integration test suite |
| `npm run db:generate` | Generate Drizzle SQL migrations into `drizzle/migrations/` |
| `npm run db:migrate` | Apply Drizzle migrations using `DATABASE_DIRECT_URL` |
| `npm run seed:owner` | Idempotently create the initial Owner account from `SEED_OWNER_*` env vars |

---

## API Overview (`/api/v1`)

- **Health**: `GET /health`, `GET /health/ready`
- **Auth**: `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/revoke-all`, `GET /api/v1/auth/me`
- **Dashboard & Alerts**: `GET /api/v1/dashboard`, `GET /api/v1/notifications`, `POST /api/v1/notifications/read-all`
- **Store Stock**: `GET/POST/PUT /api/v1/stock/products`, `GET /api/v1/stock/products/:code`, `GET /api/v1/stock/movements`, `GET /api/v1/stock/products/:code/movements`, `POST /api/v1/stock/products/:code/adjust`, `PATCH /api/v1/stock/products/:code/toggle-status`
- **Store Purchases & Sales**: `GET/POST /api/v1/purchases`, `GET/PUT /api/v1/purchases/:id`, `POST /api/v1/purchases/:id/payments`, `POST /api/v1/purchases/:id/reverse`, plus matching `/api/v1/sales` endpoints
- **Khata & Parties**: `GET/POST /api/v1/khata/customers`, `GET /api/v1/khata/customers/:code`, `POST /api/v1/khata/customers/:code/payments`, `GET/POST /api/v1/khata/suppliers`, `GET /api/v1/khata/suppliers/:codeOrName`, `POST /api/v1/khata/suppliers/:code/payments`, `GET /api/v1/khata/{customers|suppliers|farmers}/:code/ledger`
- **Aarat Trading**: `/api/v1/aarat/farmers`, `/api/v1/aarat/commodities`, `/api/v1/aarat/purchases`, `/api/v1/aarat/sales`
- **Private Attachments (R2)**: `POST /api/v1/attachments/upload-url`, `POST /api/v1/attachments/confirm`, `GET /api/v1/attachments`, `GET /api/v1/attachments/:id/download-url`, `DELETE /api/v1/attachments/:id`

---

## Supabase Connection Notes

- `DATABASE_URL`: Use Supabase Transaction/Session Pooler (`port 6543` / PgBouncer) for Express runtime traffic.
- `DATABASE_DIRECT_URL`: Use Supabase Direct Connection (`port 5432`) for `drizzle-kit migrate` / schema operations.
- `TEST_DATABASE_URL`: Isolated test PostgreSQL database only (never point tests at production).

---

## Production Deployment & Recovery

1. **Build & Migrate**: Run `npm ci && npm run build`, then `npm run db:migrate` against `DATABASE_DIRECT_URL` before rolling traffic to the new container (`Dockerfile` included).
2. **Initial Owner Provisioning**: Set `SEED_OWNER_NAME`, `SEED_OWNER_IDENTITY`, and `SEED_OWNER_PASSWORD` (minimum 12 characters) once in deployment environment, run `npm run seed:owner`, then unset `SEED_OWNER_PASSWORD`.
3. **Database Backups**: Rely on Supabase daily automated backups with Point-in-Time Recovery (PITR) enabled; verify restore drills periodically in a staging project before major schema migrations.
4. **R2 Private Bucket**: Keep Cloudflare R2 bucket private with public access disabled; configure bucket CORS to allow browser `PUT` uploads from the configured `CORS_ORIGIN` only.
