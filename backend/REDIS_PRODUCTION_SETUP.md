# How to Set Up Redis in Production (Simple Guide)

BulletRani's Java backend uses **Redis** to keep user operations fast and reliable across restarts:
- **User Cache:** Speeds up user profile, login, and balance lookups (`bulletrani:user:id:*`, `bulletrani:user:login:*`).
- **User Game Sessions:** Keeps Operations-launched player sessions (`bulletrani:user:ops_session:*`) alive even if the backend restarts.
- **Login Protection:** Tracks failed login/register attempts per IP (`bulletrani:user:auth_rl:*`, `bulletrani:user:auth_lock:*`).

> **Safe Fallback:** If Redis is turned off or temporarily unreachable, the backend automatically falls back to MongoDB and local memory without crashing the game.

---

## Option 1: Using a Cloud Redis Service (Easiest & Recommended)

Use a managed Redis provider such as **Upstash**, **Redis Cloud**, **Railway**, or **Render** (pick the same region as your backend server for lowest latency).

### Step 1: Create a Redis database
1. Sign in to your Redis provider and create a new Redis database.
2. Copy the **Connection URL** (it usually starts with `rediss://` for TLS/SSL, or `redis://`).
   Example:
   ```text
   rediss://default:YOUR_STRONG_PASSWORD@your-redis-host.example.com:6379
   ```

### Step 2: Add it to `backend-java/.env` (or your hosting environment variables)
Open `backend-java/.env` and set:

```env
REDIS_ENABLED=true
REDIS_URL=rediss://default:YOUR_STRONG_PASSWORD@your-redis-host.example.com:6379
```

*(Note: When `REDIS_URL` starts with `rediss://`, SSL/TLS is enabled automatically. You do not need to set `REDIS_HOST`, `REDIS_PORT`, or `REDIS_PASSWORD` separately when using `REDIS_URL`.)*

### Step 3: Restart the backend
Restart your Java backend service (or run `docker compose up --build -d` if deploying via Docker).

---

## Option 2: Running Redis on Your Own VPS with Docker Compose

The `backend-java/docker-compose.yml` file already includes a `redis` container (`redis:7-alpine`) with disk persistence (`redis_data`) and a healthcheck.

### Step 1: Protect port `6379` (Very Important!)
Never leave port `6379` open to the public internet on a VPS.
- In your cloud firewall / Security Group / `ufw`, **block incoming `6379` from `0.0.0.0/0`**.
- The `backend` container talks to `redis` over Docker's private internal network (`REDIS_HOST=redis`).
- If `backend` and `redis` are on the same machine, you can also remove `"6379:6379"` from `ports:` in `backend-java/docker-compose.yml` so Redis is only reachable inside Docker.

### Step 2: Set environment variables in `backend-java/.env`
```env
REDIS_ENABLED=true
REDIS_URL=
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_USER_TTL_SECONDS=300
REDIS_SESSION_TTL_SECONDS=86400
```

### Step 3: Start the stack
From the `backend-java` folder:

```bash
docker compose up --build -d
```

---

## Option 3: Connecting to an Existing Redis Server (Host + Password)

If your Redis provider gives you separate fields instead of a single URL, set these in `backend-java/.env`:

```env
REDIS_ENABLED=true
REDIS_URL=
REDIS_HOST=your-redis-host.example.com
REDIS_PORT=6379
REDIS_USERNAME=default
REDIS_PASSWORD=YOUR_STRONG_PASSWORD
REDIS_SSL=true
REDIS_DATABASE=0
```

---

## All Redis Environment Variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `REDIS_ENABLED` | `false` | Set `true` to turn Redis on (`true` automatically if `REDIS_URL` is set) |
| `REDIS_URL` | *(empty)* | Full URL like `rediss://user:pass@host:6379/0` |
| `REDIS_HOST` | `localhost` | Redis server hostname (use `redis` in Docker Compose) |
| `REDIS_PORT` | `6379` | Redis port |
| `REDIS_USERNAME` | *(empty)* | Redis ACL username (if required by your provider) |
| `REDIS_PASSWORD` | *(empty)* | Redis password |
| `REDIS_SSL` | `false` | Set `true` if TLS is required and you are not using `rediss://` |
| `REDIS_DATABASE` | `0` | Redis logical database index (`0`–`15`) |
| `REDIS_TIMEOUT_MS` | `2000` | Command timeout in milliseconds |
| `REDIS_USER_TTL_SECONDS` | `300` | How long cached user profiles stay in Redis (5 minutes) |
| `REDIS_SESSION_TTL_SECONDS` | `86400` | How long booted Operations user sessions stay in Redis (24 hours) |

---

## How to Check That Redis Is Working

1. **Check the backend startup logs:**
   You should see:
   ```text
   ⚡ Redis connected for user cache & sessions (<host>:<port>)
   ```

2. **Check the health endpoint:**
   Open or curl `https://your-api-domain/api/health` (or `http://localhost:5000/api/health`):
   ```json
   {
     "status": "ok",
     "time": "...",
     "engine": "spring-boot",
     "redis": "up"
   }
   ```
   - `"up"` = Connected and working.
   - `"disabled"` = Redis is turned off in `.env`.
   - `"degraded"` = Enabled, but the backend cannot reach Redis right now (MongoDB/in-memory fallback is active).

3. **Optional — inspect keys inside Redis (Docker):**
   ```bash
   docker exec -it bulletrani-redis redis-cli ping
   docker exec -it bulletrani-redis redis-cli keys "bulletrani:user:*"
   ```

---

## Production Safety Checklist

- [ ] **Use TLS (`rediss://` or `REDIS_SSL=true`)** whenever Redis runs over the internet or on a separate server.
- [ ] **Always use a strong `REDIS_PASSWORD`** if Redis is accessible over any network.
- [ ] **Block port `6379`** in your firewall so strangers cannot connect directly to Redis.
- [ ] **Set `REDIS_ENABLED=true`** in your production environment (and verify `/api/health` shows `"redis": "up"`).
- [ ] **Keep MongoDB (`MONGODB_URI`) healthy** — Redis is a cache & session layer; MongoDB remains your permanent database.
