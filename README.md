# Cadence — Task Management & Team Collaboration Platform

Cadence is a multi-tenant MERN task management and team collaboration platform built around workspace isolation, private projects, role-based access control, persistent Kanban ordering, real-time synchronization, and durable MongoDB-backed background jobs.

## Problem Statement

Small engineering teams, startups, and agencies often coordinate work across disconnected chats, spreadsheets, and email threads, leaving task ownership, review status, and deadlines unclear. Cadence centralizes workspace membership, private project access, task lifecycles, comments, attachments, deadline reminders, and aggregate analytics in a single application.

## Key Features

- **Authentication & Sessions**: Email/password registration and verification, login/logout, password recovery, profile management, short-lived in-memory JWT access tokens, rotating opaque HttpOnly refresh cookies with token-family reuse detection, and server-side Google OAuth 2.0 (PKCE + `state` + `nonce` + explicit account linking).
- **Multi-Tenant Workspaces & RBAC**: Multiple organizations per user, workspace switching (with query cache reset), email invitations (hashed tokens, duplicate prevention, expiry enforcement), Owner/Admin/Member workspace roles, project-scoped Project Manager role, atomic ownership transfer, and active-task guards before leaving or removing members.
- **Private Projects**: Create, edit, archive (read-only), restore, and soft-delete projects. Ordinary members only see projects they are explicitly assigned to; Owners and Admins access all workspace projects.
- **Tasks & My Tasks**: Full task CRUD, nullable single assignee (must be an active project member), UTC deadlines with overdue detection, priorities, tags (max 20), embedded checklists (max 50), 1-level subtasks (`parentTaskId`), search/filtering/sorting, cursor pagination, optimistic concurrency (`version`), and a workspace-scoped My Tasks view.
- **Kanban Board**: Four fixed columns (To Do, In Progress, In Review, Completed) using `dnd-kit`, numeric gap ranking (`1024` increments) with rebalance, `boardVersion` transaction serialization, optimistic updates with rollback on conflict, keyboard-accessible task moves, and drag reordering disabled while filtered.
- **Collaboration & Private Files**: Plain-text comments (XSS-safe) with validated member mentions, append-only activity logs with secret redaction, and private image/PDF uploads (`<= 5 MB`) validated by magic bytes with 120-second signed download URLs (`nosniff`, `attachment` disposition for PDFs).
- **Real-Time Sync**: Authenticated Socket.IO connections with server-verified workspace and project rooms, post-commit invalidation events, room eviction on membership removal, and query refetching on reconnect.
- **Notifications & Durable Jobs**: Deduplicated in-app notification inbox and a MongoDB `jobs` collection supporting atomic lease locking, exponential backoff retries (max 5), suppression for completed/reassigned/archived tasks, and an HMAC-signed `POST /api/v1/internal/jobs/run` endpoint for external schedulers.
- **Analytics**: Real MongoDB aggregation pipelines reporting totals, status and priority counts, project completion percentages, workload distribution, upcoming deadlines, and recent activity (excluding archived and deleted projects). Task counts reflect workload volume, not individual productivity.
- **Responsive UI & Theming**: Neutral light theme and CSS-variable dark mode toggle across desktop, tablet, and mobile viewports.

## Technology Stack

- **Frontend (`frontend/`)**: React 18, Vite, JavaScript/JSX, Plain CSS & CSS Modules, React Router, Axios, TanStack Query, React Context, React Hook Form, Zod, `dnd-kit`, Recharts, Lucide React, Socket.IO Client.
- **Backend (`backend/`)**: Node.js 20+, Express.js, MongoDB, Mongoose, `bcrypt`, `jsonwebtoken`, `google-auth-library`, Socket.IO, Nodemailer / Resend HTTPS email adapter, Multer, private storage adapter (local disk or S3-compatible/Supabase bucket), Pino, Helmet, `express-rate-limit`, Zod, Swagger/OpenAPI.
- **Testing & Tooling**: Vitest, Supertest, `MongoMemoryReplSet`, React Testing Library, ESLint.

## System Architecture

Cadence is structured as a modular monolith: a single Express API hosts independent domain modules, the Socket.IO server, and the authenticated HTTP job runner triggered by an external scheduler.

```mermaid
flowchart LR
  Browser["React + Vite + TanStack Query"] -->|HTTPS REST| API["Express API + Tenant/RBAC Middleware"]
  Browser <-->|Authenticated WebSocket| IO["Socket.IO Gateway"]
  API --> Modules["Domain Modules (Auth, Orgs, Projects, Tasks, Comments, Attachments, Notifications, Analytics)"]
  Modules --> Mongo["MongoDB Replica Set"]
  Modules --> Storage["Private Storage (Local / S3-compatible)"]
  Modules --> Email["Email Adapter (Resend / SMTP / Dev Log)"]
  Scheduler["External Scheduler"] -->|HMAC-Signed POST| JobRunner["/api/v1/internal/jobs/run"]
  JobRunner --> Mongo
  JobRunner --> Email
  Modules -. post-commit emit .-> IO
```

Dependency direction inside each backend module follows `route -> middleware -> controller -> service -> model/provider`. Interactive OpenAPI documentation is served at `GET /api/docs` (spec JSON at `GET /api/openapi.json`).

## Folder Structure

```text
task-manager/
├── backend/
│   ├── src/
│   │   ├── app.js              # Express setup, middleware, route mounting
│   │   ├── server.js           # HTTP & Socket.IO startup, graceful shutdown
│   │   ├── config/             # Env validation (Zod), MongoDB, email, storage
│   │   ├── docs/               # OpenAPI 3.0 specification
│   │   ├── jobs/               # Job model, service, lease runner, scheduler route
│   │   ├── middleware/         # Auth, tenant/RBAC, CSRF, validation, rate limits, errors
│   │   ├── modules/            # auth, organizations, projects, tasks, comments,
│   │   │                       # attachments, notifications, analytics
│   │   ├── scripts/            # Demo seed script & explicit index sync script
│   │   ├── sockets/            # JWT handshake, room authorization, emitters
│   │   ├── tests/              # Unit & replica-set integration tests
│   │   └── utils/              # Errors, tokens, helpers, constants, logger
│   ├── .env.example
│   ├── eslint.config.js
│   ├── package.json
│   └── vitest.config.js
├── frontend/
│   ├── src/
│   │   ├── App.jsx             # Router, providers, route guards
│   │   ├── main.jsx            # Entry point & global styles
│   │   ├── components/         # Reusable UI primitives & TaskDrawer
│   │   ├── features/board/     # dnd-kit Kanban board
│   │   ├── hooks/              # Socket.IO sync hook
│   │   ├── layouts/            # Responsive AppShell (sidebar + topbar)
│   │   ├── pages/              # Route-level pages
│   │   ├── services/           # Axios client & single-flight token refresh
│   │   ├── state/              # AuthContext & UIContext (theme, toasts)
│   │   ├── styles/             # CSS tokens (light/dark) & global styles
│   │   ├── tests/              # Vitest + React Testing Library tests
│   │   └── utils/              # Date, status, role & formatting helpers
│   ├── .env.example
│   ├── eslint.config.js
│   ├── index.html
│   ├── package.json
│   ├── vercel.json
│   └── vite.config.js
├── .gitignore
└── README.md
```

## Prerequisites

- Node.js 20 or newer and npm
- MongoDB Atlas M0 cluster or local MongoDB replica set (transactions require a replica set)

## Local Installation

```bash
# Install backend dependencies
cd backend
npm install

# Install frontend dependencies
cd ../frontend
npm install
```

## Environment Variables

Copy the example files (or edit the generated local `.env` files, which are ignored by Git):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### Backend (`backend/.env`)

- **Core**: `NODE_ENV`, `PORT`, `LOG_LEVEL`
- **Database**: `MONGODB_URI`, `ALLOW_IN_MEMORY_DB` (set `true` only for local dev without MongoDB; forbidden in production)
- **Auth & Secrets**: `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_ACCESS_EXPIRES`, `REFRESH_TOKEN_DAYS`, `DOWNLOAD_TOKEN_SECRET`, `JOB_SECRET` (refresh tokens are opaque SHA-256-hashed DB records, so no separate JWT refresh secret is used)
- **Origins & Cookies**: `APP_ORIGIN`, `API_ORIGIN`, `ADDITIONAL_ALLOWED_ORIGINS`, `COOKIE_SAMESITE` (`lax` locally, `none` for cross-site HTTPS), `TRUST_PROXY`
- **Google OAuth (optional)**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`
- **Email (optional in dev)**: `EMAIL_PROVIDER` (`smtp` | `resend` | `log`), `EMAIL_FROM`, `EMAIL_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`
- **Private Storage**: `STORAGE_PROVIDER` (`local` | `s3`), `LOCAL_STORAGE_DIR`, `STORAGE_URL`, `STORAGE_KEY`, `STORAGE_SECRET`, `STORAGE_BUCKET`, `STORAGE_REGION`
- **Seeding Guard**: `ALLOW_DEMO_SEED` (`true` in dev only; never enable in production)

### Frontend (`frontend/.env`)

- `VITE_API_URL` — Public backend REST base URL (default: `http://localhost:5000/api/v1`)
- `VITE_SOCKET_URL` — Public Socket.IO server origin (default: `http://localhost:5000`)

Never place backend secrets in `VITE_*` variables.

## Running Locally

Start both servers in separate terminals:

```bash
# Terminal 1 — Backend API & Socket.IO (http://localhost:5000, docs at /api/docs)
cd backend
npm run dev

# Terminal 2 — Frontend Vite dev server (http://localhost:5173)
cd frontend
npm run dev
```

To populate development sample data across two isolated organizations (requires a running MongoDB replica set via `MONGODB_URI` or `ALLOW_IN_MEMORY_DB=true`):

```bash
cd backend
npm run seed
```

Demo accounts (all share password `CadenceDemo!2026`):

| Email | Workspace | Role |
| --- | --- | --- |
| `maya@northstar.demo` | Northstar Digital | Owner |
| `david@northstar.demo` | Northstar Digital | Admin |
| `priya@northstar.demo` | Northstar Digital | Member / Project Manager |
| `liam@northstar.demo` | Northstar Digital | Member (no access to Internal API project) |
| `elena@foundry.demo` | Foundry Studio | Owner (separate tenant) |
| `sam@foundry.demo` | Foundry Studio | Member (separate tenant) |

## Database Design Summary

All tenant-owned collections carry `orgId` and compound indexes aligned to access patterns. Multi-document invariants (workspace creation, ownership transfer, invitation acceptance, task assignment + outbox, and Kanban moves) run inside MongoDB transactions.

- **Identity & Auth**: `users` (unique `email`, partial unique `googleSub`), `sessions` (unique `tokenHash`, TTL `expiresAt`), `auth_tokens` (single-use `verify`/`reset`, TTL), `oauth_states` (PKCE verifier & nonce, TTL).
- **Tenants & Access**: `organizations` (soft-deleted), `organization_members` (partial unique active owner per org), `invitations` (hashed token, partial unique pending per `(orgId, email)`), `project_members` (private project access & `manager`/`member` role).
- **Work & Collaboration**: `projects` (holds `boardVersion`), `tasks` (indexed on `(orgId, projectId, status, rank, _id)` and `(orgId, assigneeId, status, dueAt)`), `comments`, `attachments` (unique `storageKey`, `<= 5242880` bytes), `activity_logs` (append-only).
- **Async & Inbox**: `notifications` (unique `(userId, eventKey)`), `jobs` (unique `eventKey`, indexed on `(state, runAt)` and `(state, leaseUntil)`).

## Authentication & Authorization Overview

- Access JWTs (15 min) carry only `sub`, `sid`, and `auth_time` — never role or organization claims — and stay strictly in browser memory.
- Opaque refresh tokens are hashed with SHA-256 in MongoDB and rotated via `HttpOnly` cookies; presenting a revoked token revokes the entire session family.
- State-changing cookie routes (`/auth/refresh`, `/auth/logout`) validate `Origin` and double-submit `X-CSRF-Token`.
- Every tenant route resolves current active membership from MongoDB and returns `404` for nonexistent or inaccessible workspaces/private projects to avoid tenant enumeration.
- Google OAuth validates authorization code, PKCE verifier, `state`, `nonce`, and `email_verified`, and never silently merges into an existing password account.

## Real-Time Collaboration Overview

Socket.IO authenticates connections during the handshake using the access JWT, disconnects on token expiry, verifies workspace/project membership on every `subscribe` request (with acknowledgements), and immediately evicts sockets from rooms when membership is revoked. REST remains the source of truth; socket events carry IDs and version numbers to trigger TanStack Query invalidations, and reconnecting clients refetch active queries.

## Background Jobs & Notifications

Task assignment, status change, mention, invitation, and deadline reminder emails/events (`dueAt - 24h`, `dueAt`, and overdue) are enqueued atomically into the MongoDB `jobs` collection. An external scheduler triggers `POST /api/v1/internal/jobs/run` with HMAC-signed `X-Job-Timestamp` and `X-Job-Signature` headers (or `X-Job-Secret`). The runner claims bounded batches via atomic leases, retries transient failures with exponential backoff up to 5 attempts, and suppresses reminders for completed, reassigned, deleted, or archived tasks. In-app notifications are deduplicated by unique `(userId, eventKey)`.

## API Overview

Base path: `/api/v1`. Responses use `{ data, meta }` on success and `{ error: { code, message, details, requestId } }` on failure. Key error codes include `400` malformed/unsafe input, `401` unauthenticated/expired, `403` forbidden/CSRF, `404` missing or inaccessible tenant resource, `409` optimistic concurrency/duplicate/archived conflict, `410` expired token/invite, `413` oversized upload, `415` unsupported media/magic bytes, `422` semantic validation, and `429` rate limit. Browse full endpoint schemas at `http://localhost:5000/api/docs`.

## Testing & Linting

```bash
# Backend unit + real MongoDB replica-set integration tests (uses MongoMemoryReplSet)
cd backend
npm test
npm run lint

# Frontend component tests, lint & production build
cd ../frontend
npm test
npm run lint
npm run build
```

Backend integration tests verify registration duplicates, unverified login denial, single-use verification, refresh rotation & family reuse revocation, cross-tenant and private project `404` isolation, invitation lifecycle, RBAC enforcement, `422` non-project assignee rejection, `409` active-task removal/leave guards, concurrent Kanban moves (`[200, 409]`), spoofed SVG rejection (`415`), signed downloads, HMAC scheduler auth, completed-task reminder suppression, and zero-safe analytics.

## Future Deployment Guide (Vercel, Render & MongoDB Atlas)

1. **MongoDB Atlas**: Provision an M0 cluster with a least-privilege DB user and set `MONGODB_URI`. After deployment, run `npm run indexes` inside `backend/` to sync all Mongoose indexes.
2. **Backend (Render)**: Deploy `backend/` as a Node Web Service (`buildCommand: npm ci`, `startCommand: npm start`, health check `/api/v1/health`). Set `NODE_ENV=production`, `TRUST_PROXY=1`, `COOKIE_SAMESITE=none` (for cross-site HTTPS), strong secrets (`JWT_SECRET`, `DOWNLOAD_TOKEN_SECRET`, `JOB_SECRET`), exact `APP_ORIGIN` / `API_ORIGIN`, email provider credentials (`EMAIL_PROVIDER=resend`), S3/Supabase private storage credentials, and optional Google OAuth keys.
3. **Frontend (Vercel)**: Deploy `frontend/` with Vite defaults (`frontend/vercel.json` handles SPA routing). Configure only `VITE_API_URL` and `VITE_SOCKET_URL`. Note: browsers may block cross-site refresh cookies between separate domains — prefer same-site custom subdomains or a same-origin `/api` proxy if needed.
4. **External Scheduler**: Configure any cron service (e.g., GitHub Actions workflow, cron-job.org) to send an authenticated `POST` to `/api/v1/internal/jobs/run` every 10–15 minutes using HMAC-signed timestamp headers (`X-Job-Timestamp`, `X-Job-Signature`) or `X-Job-Secret`.

## Known Limitations

- Free-tier hosting (Render/Vercel/cron runners) may experience cold starts or delayed scheduler runs; exact-time email delivery is not guaranteed.
- External email delivery is at-least-once when provider timeouts occur; in-app notifications are strictly deduplicated.
- Uploaded files are validated by size (`<= 5 MB`), extension/MIME, and magic bytes, but antivirus/malware scanning is not included in the baseline.
- Rate limiting uses an in-memory single-instance store; multi-instance horizontal scaling requires a shared store (e.g., Redis) and a Socket.IO adapter.
- Live Google OAuth, SMTP/Resend email delivery, and cloud S3/Supabase storage require external credentials for end-to-end verification.
- Playwright multi-user E2E browser automation has not yet been executed in this repository.
