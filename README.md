# API Sentinel — API Monitoring & Analytics Platform

A full-stack API monitoring, incident management, email alerting, and SLA analytics platform built with **Node.js, Express, React, PostgreSQL, Redis, and Docker**.

## Key Features

- **Uptime & Latency Monitoring**: Active HTTP/HTTPS probing with configurable methods, headers, expected status codes, response keyword assertions, timeouts, and check intervals.
- **Slow & Failed Endpoint Detection**: Automatic status classification (`up`, `degraded`, `down`) using configurable `slow_threshold_ms`, `failure_threshold`, and `recovery_threshold` to avoid alert flapping.
- **Distributed-Safe Scheduler**: Redis `SET NX EX` locks ensure multiple backend replicas never double-probe the same monitor.
- **Real-Time Analytics**: Redis Pub/Sub → Server-Sent Events (`/api/stream`) pushes live check completions, incident changes, and alert deliveries straight to the React dashboard.
- **Redis Caching**: Overview and per-monitor percentile aggregations (`avg`, `p50`, `p95`, `p99`) are cached in Redis with automatic invalidation on new probes.
- **Email Alerts**: Styled HTML + text alerts via Nodemailer for `down`, `degraded`, and `recovery` events with Redis-backed cooldown deduplication. Works in preview/simulated mode when SMTP isn't configured, or delivers real emails when `SMTP_*` env vars are set.
- **Uptime Reports**: Persisted SLA snapshots in PostgreSQL with overall and per-monitor uptime %, latency percentiles, incident count, downtime duration, and one-click **CSV**, **JSON**, and **Printable HTML** exports.

## Architecture

```text
React (Vite / Nginx)
   │  REST (/api/*) + SSE (/api/stream)
   ▼
Express API Server (horizontally scalable)
   ├── Distributed Scheduler (Redis NX locks)
   ├── HTTP Probe Engine (latency, status, keyword, slow threshold)
   ├── Incident Engine (auto-open / escalate / acknowledge / resolve)
   ├── Alert Service (Nodemailer SMTP + Redis cooldown dedup)
   ├── Analytics & Report Services (PostgreSQL PERCENTILE_CONT + Redis cache)
   └── Redis Pub/Sub Fan-out → SSE clients
          │                    │
          ▼                    ▼
     PostgreSQL             Redis
```

## Quick Start with Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

- Dashboard: http://localhost:3000
- API Server: http://localhost:4000/api/health

To load sample monitors, 24h metrics, incidents, and alert rules:

```bash
docker compose exec api npm run seed
```

## Security

- Set `AUTH_PASSWORD` in `.env` to require a login (user `AUTH_USER`, default `admin`). Use HTTPS in front of it.
- Docker Compose publishes ports on `127.0.0.1` only. Set a password and change the database credentials before exposing them.
- `BLOCK_PRIVATE_IPS=true` stops monitors from probing internal addresses, including through redirects. The demo seed targets are local, so leave it `false` for the demo. It does not defend against DNS rebinding; use network egress rules for that.

## Local Development (without Docker)

Requires Node.js 20+, PostgreSQL 15+, and Redis 7+.

```bash
# 1. Backend
cd backend
npm install
cp ../.env.example .env   # adjust DATABASE_URL / REDIS_URL if needed
npm run seed              # optional realistic demo data + synthetic targets
npm run dev               # http://localhost:4000

# 2. Frontend (separate terminal)
cd frontend
npm install
npm run dev               # http://localhost:5173 (proxies /api to :4000)
```

## Built-in Synthetic Target Endpoints

For zero-dependency local testing and demos, the backend exposes:

- `GET /api/synthetic/healthy` — fast 200 OK (~25–90ms)
- `GET /api/synthetic/slow` — slow 200 OK (~750–1350ms, triggers `degraded` alerts)
- `GET /api/synthetic/flaky` — intermittent 503 failures (~35%)
- `GET /api/synthetic/down` — always returns HTTP 500

## REST API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Health check for PostgreSQL, Redis, and SSE client count |
| `GET` | `/api/stream` | Server-Sent Events live feed |
| `GET` | `/api/analytics/overview?hours=24` | Fleet KPIs, time-series latency, problem endpoints, recent checks |
| `GET` | `/api/monitors` | List monitors with 24h uptime, avg latency, and heartbeat strip |
| `POST` | `/api/monitors` | Create a monitor |
| `PUT` | `/api/monitors/:id` | Update a monitor |
| `POST` | `/api/monitors/:id/toggle` | Pause / resume monitor |
| `POST` | `/api/monitors/:id/check` | Trigger an immediate probe |
| `GET` | `/api/monitors/:id/metrics?hours=24` | Monitor percentiles (`p50/p95/p99`), trend, heartbeats, incidents |
| `GET` | `/api/monitors/:id/checks?limit=50` | Raw probe history |
| `GET` | `/api/incidents` | List incidents (filterable by `status` and `severity`) |
| `POST` | `/api/incidents/:id/acknowledge` | Acknowledge an open incident |
| `POST` | `/api/incidents/:id/resolve` | Resolve an active incident |
| `GET` | `/api/alerts/rules` | List alert routing rules |
| `POST` | `/api/alerts/rules` | Create an alert rule |
| `POST` | `/api/alerts/test` | Send or preview a test email alert |
| `GET` | `/api/alerts/logs` | View email delivery log |
| `POST` | `/api/reports/generate` | Generate and persist an uptime report snapshot |
| `GET` | `/api/reports/:id/export?format=csv\|json\|html` | Export report snapshot |

## Testing

```bash
cd backend
npm test
```
