# JetX Admin

Enterprise backoffice for JetX — same layout and tabs as BulletRani Admin, pointed at the JetX game backend.

## Tabs
- Financial Overview
- Live Flight Radar
- Pilot Management
- Risk & Math Config
- Provider Integration
- Operations Launch
- Provably Fair Ledger
- All Transactions

## Run locally

Requires the JetX backend on `:5000` (API) and `:5001` (Socket.IO).

```bat
cd admin
npm install
npm run dev
```

Opens at **http://localhost:3001**

Login with backend admin credentials (`admin` / `ADMIN_PASSWORD` from `backend/.env`).

## Env

Copy `.env.example` → `.env`:

```
VITE_API_BASE=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5001
```
