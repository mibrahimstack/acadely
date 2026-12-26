# Acadely — Deployment

This guide deploys Acadely on one Linux server with Docker Compose: the web app, the worker, the AI engine, a local model runtime (Ollama), MongoDB, Redis and Qdrant, behind Caddy for HTTPS. Everything is in [`infrastructure/deploy`](../infrastructure/deploy). Nothing leaves the server except the Google APIs the student connects.

The steps below were followed on a fresh project on 2026-12-10 (see [Verification](#verification)).

## 1. What you need
- A Linux server with Docker Engine 27+ and the Compose plugin. The local model runs on the CPU; the development machine (8 GB RAM, no GPU) ran `granite4.2:3b` alongside the full stack, with an assignment analysis taking a few minutes (timings in [testing.md](testing.md)). More RAM and cores make it faster; a GPU needs the Ollama GPU setup from Ollama's documentation.
- A domain name whose DNS `A`/`AAAA` record points at the server, and ports 80 and 443 open. Caddy gets the certificate from Let's Encrypt automatically.
- A Google Cloud project with OAuth set up as in [google-integration.md §4](google-integration.md#4-setup). Register this redirect URI: `https://<your domain>/api/auth/google/callback`. Gmail (restricted scope) stays limited to test users unless the app passes Google's verification and security assessment (§2.4 there).

## 2. Get the code and settings
```sh
git clone https://github.com/mibrahimstack/acadely.git
cd acadely/infrastructure/deploy
cp production.env.example .env
chmod 600 .env
```
Fill in every value in `.env` (the file explains each one):

| Setting | Value |
|---|---|
| `ACADELY_DOMAIN`, `APP_URL` | Your domain, and `https://` + the domain |
| `AI_ENGINE_TOKEN`, `MONGO_PASSWORD`, `REDIS_PASSWORD`, `QDRANT_API_KEY` | A fresh random value each: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` (or `openssl rand -base64 32 \| tr '+/' '-_' \| tr -d '='`) |
| `TOKEN_ENCRYPTION_KEYS` | `v1:` + 32 random bytes in base64: `node -e "console.log('v1:'+require('crypto').randomBytes(32).toString('base64'))"`. **Back this key up separately**: without it, stored Google tokens can't be decrypted (students would have to sign in again) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From the Cloud Console |
| `AI_MODEL`, `EMBED_MODEL` | Keep the evaluated defaults unless you re-run the evaluations ([testing.md](testing.md)) |

`.env` is ignored by git. Never commit it or paste it anywhere.

## 3. Start
```sh
docker compose -f docker-compose.prod.yml up -d --build
```
The first build takes several minutes. Compose starts the data stores first and each service only after its dependencies report healthy. The worker creates the database indexes when it starts, so there is no separate migration step.

## 4. Pull the models
The `ollama` service starts empty. Pull the two models once (they are kept in the `ollama-data` volume):
```sh
docker compose -f docker-compose.prod.yml exec ollama ollama pull granite4.2:3b
docker compose -f docker-compose.prod.yml exec ollama ollama pull embeddinggemma:300m
```
Use the names you set in `AI_MODEL` and `EMBED_MODEL`. To use an Ollama that runs elsewhere (for example on a GPU machine on a private network), set `OLLAMA_URL` in `.env`; never expose Ollama to the internet, it has no authentication.

## 5. Check health
```sh
docker compose -f docker-compose.prod.yml ps          # every service "healthy"
curl -s https://<your domain>/api/health              # {"status":"ok",...}
```
`/api/health` reports MongoDB, Redis and the AI engine; it answers 503 with the failing service if one is down. Service health checks:

| Service | Check |
|---|---|
| web | answers on `/api/health` |
| worker | `http://localhost:4100/health` inside the container (heartbeat and data stores); bound to loopback |
| ai-engine | `/v1/health` |
| mongo, redis | `ping` |
| qdrant | `/healthz` |
| ollama | `ollama list` |

Then open `https://<your domain>`, sign in with Google, and press **Sync now** on the dashboard.

## 6. Security of this setup
- **Only Caddy publishes ports.** MongoDB, Redis, Qdrant, Ollama, the AI engine and the worker are reachable only on the Compose network.
- **Every data store requires credentials**: MongoDB root user, Redis `requirepass`, Qdrant API key. The AI engine requires `AI_ENGINE_TOKEN` from web and worker.
- **HTTPS everywhere**: Caddy redirects HTTP to HTTPS; the web image is built with `APP_URL`, which turns on HSTS and `upgrade-insecure-requests` ([security.md §9](security.md)). If you change the domain, rebuild (`up -d --build`).
- **Client IPs for rate limits** come from `X-Forwarded-For`, which Caddy sets to the real client address (it doesn't trust client-sent values by default). If you put another proxy or CDN in front, configure Caddy's `trusted_proxies` for it.
- Containers run as non-root users (web, worker, AI engine, Qdrant). Images are pinned to exact versions.
- Keep the host patched and the firewall limited to 22, 80 and 443.

## 7. Backups
MongoDB holds all application data; Qdrant holds the search index for the assistant (it can be rebuilt by re-indexing, but restoring is faster). Redis holds only queue state: schedules are re-created when the worker starts, and is not backed up.

```sh
cd infrastructure/deploy
sh ../scripts/backup.sh /var/backups/acadely
```
This writes `/var/backups/acadely/<UTC time>/mongo.archive.gz` and `qdrant.tar`, then checks that both archives can be read (`mongorestore --dryRun`, `tar -t`). Credentials are read inside the containers, never passed on the command line.

- **Schedule it** (for example daily with cron: `0 3 * * * cd /srv/acadely/infrastructure/deploy && sh ../scripts/backup.sh /var/backups/acadely`).
- **Copy backups off the server** and encrypt them there; they contain students' academic data. Keep `TOKEN_ENCRYPTION_KEYS` in a different place from the backups.
- **Keep a limited number** and delete older ones, in line with the retention you publish in your privacy policy (a deleted account must not live on in backups forever; 30 days is a common choice).

### Restore
```sh
cd infrastructure/deploy
sh ../scripts/restore.sh /var/backups/acadely/<UTC time>
```
It stops web and worker, replaces MongoDB's data (`--drop`) and the Qdrant collections, and starts them again. Test a restore after the first backup, not after the first incident.

## 8. Updates
```sh
git pull
docker compose -f docker-compose.prod.yml up -d --build
```
Back up first. The data model only adds fields and indexes (the worker applies them at start). Read [implementation-log.md](implementation-log.md) for changes that need an action.

**Rotating the token key:** add a new key in front, `TOKEN_ENCRYPTION_KEYS=v2:<new>,v1:<old>`, and restart. New tokens use `v2`, old ones still decrypt; remove `v1` once every student has signed in again or after the longest refresh-token lifetime.

## 9. Privacy and legal
Before inviting students, publish a privacy policy. [privacy-policy-template.md](privacy-policy-template.md) describes exactly what this code stores and for how long; fill in the bracketed parts and have it reviewed for your jurisdiction and institution. Google's OAuth consent screen needs its URL.

## 10. Troubleshooting
| Symptom | Check |
|---|---|
| Caddy can't get a certificate | DNS points at the server; ports 80 and 443 reachable from the internet; `docker compose logs caddy` |
| `/api/health` says `ai` is down | `docker compose logs ai-engine`; models pulled (step 4) |
| Sign-in fails with `redirect_uri_mismatch` | The redirect URI in the Cloud Console equals `APP_URL` + `/api/auth/google/callback` exactly |
| Analysis times out | Raise `AI_TIMEOUT_S`, or use a smaller model or faster hardware |
| A service is `unhealthy` | `docker compose -f docker-compose.prod.yml logs <service>` |

## 11. Demo only, on Vercel
To share a link without running a server: the landing page and `/demo` need no database, Google project or AI model. Nobody can sign in there, and the sign-in page says so and points to the demo.

1. At [vercel.com/new](https://vercel.com/new), sign in with GitHub and import the repository.
2. Next to **Root Directory**, click **Edit** and choose `apps/web`. The build also needs files outside that folder (`packages/`, `infrastructure/`), so if the project has a setting for including them, leave it on.
3. Add **no environment variables**. Never put a real `.env` there: this deployment doesn't use it.
4. **Deploy.** Later pushes to `main` redeploy it.

From a computer instead, without connecting GitHub: in a fresh clone with no `.env`, run `npx vercel login`, `npx vercel project create acadely`, `npx vercel project update acadely --root-directory apps/web --framework nextjs --source-files-outside-root-directory`, `npx vercel link --project acadely` and `npx vercel deploy --prod`. Pushes don't redeploy it then; run the last command again. The live demo, https://acadely-five.vercel.app, is deployed this way.

`/api/health` answers 503 on this deployment, correctly: there are no data stores. The link preview (LinkedIn, WhatsApp) comes from `apps/web/app/opengraph-image.png`; to refresh it, see `apps/web/e2e/screenshots.spec.ts`.

## Verification
Followed on 2026-12-10 on the development machine (Docker Desktop 29, WSL 2), as a separate Compose project with `ACADELY_DOMAIN=localhost`, `HTTP_PORT=8080`, `HTTPS_PORT=8443`, fresh random secrets, and `OLLAMA_URL` pointing at the host's Ollama (the models were already pulled there):

| Check | Result |
|---|---|
| `up -d --build` from a clean state | All 8 services started; all with a health check reported healthy |
| `GET https://localhost:8443/api/health` | `{"status":"ok","services":{"mongo":"ok","redis":"ok","aiEngine":"ok"}}` |
| `http://` | 308 redirect to `https://` |
| Response headers | CSP and `Strict-Transport-Security: max-age=63072000; includeSubDomains` (the image was built with an https `APP_URL`) |
| Pages through Caddy | `/` and `/demo/dashboard` 200 |
| Unauthenticated access to the stores, from inside the network | Redis `WRONGPASS`, Qdrant `401 Unauthorized`, MongoDB "requires authentication" |
| Backup → delete → restore | A marker document in MongoDB and a Qdrant collection with one point were backed up, deleted and restored; web and worker were healthy again afterwards |

**Found by this run and fixed before committing:** the production AI-engine image didn't have its virtualenv on `PATH`, so the Qdrant backup step couldn't import its HTTP client; a failed restore left web and worker stopped (they are now restarted on any exit); the archive check misread Windows paths. Not covered by this run: a public domain with a Let's Encrypt certificate (Caddy used its local CA for `localhost`), sign-in with Google on the deployed instance, and pulling the models into the `ollama` container.
