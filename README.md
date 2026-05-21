# baileys-cli (`bwa`)

A Bun-first WhatsApp CLI: long-running daemon + thin CLI, with per-profile SQLite (Drizzle) persistence, an HTTP/JSON API over a Unix socket, and a Baileys-backed WhatsApp connection. Auth state (creds + Signal keys) lives in the DB — no `auth/` directory on disk.

Designed to be driven by humans and by AI agents (OpenClaw, Claude Code) over the local HTTP API. v1 ships daemon + CLI + HTTP + persistence + scheduler; TUI, MCP, and webhook/SSE layers are deferred.

## Install

```bash
bun install
```

Requires Bun ≥ 1.3.

## Build a standalone binary

```bash
bun run build
```

Produces `./bin/bwa` — a single Mach-O / ELF executable (~68 MB on macOS arm64) with no runtime dependency on Bun or Node. The build step regenerates embedded SQL migrations from `db/migrations/` so the binary can migrate per-profile databases without filesystem access to the migrations folder.

Cross-platform: `bun build --compile --target=bun-linux-x64 …` (and friends).

## Quickstart

```bash
# 1. Start the daemon (auth state will be empty — first run prints a QR)
bwa daemon start --profile work --foreground

# 2. (other terminal) — once it's running:
bwa daemon status --profile work
bwa chats list --profile work
bwa send text "+62XXXXXXXXXX" "hello" --profile work

# 3. Pairing-code login (no camera needed)
bwa login --pairing-code "+62XXXXXXXXXX" --profile work
```

Default profile is `default` — `--profile` only needed when juggling multiple accounts. Profile data is stored at `~/.bwa/<profile>/`:

```
~/.bwa/<profile>/
  sqlite.db        # creds, Signal keys, chats, messages, queue
  media/           # downloaded media files (named by sha256)
  api.sock         # unix socket — always served
  daemon.lock      # {pid, socketPath, port?, ...}
  token            # bearer token for TCP (only if started with --port)
  logs/            # daemon stdout/stderr when detached
```

## CLI

```text
bwa <command> [args...] [--profile <name>]

Daemon:
  daemon start [--port N] [--foreground]
  daemon stop
  daemon status

Auth:
  login [--pairing-code +<phone>]
  logout

Read:
  chats list [--limit N] [--group | --dm] [--search Q]
  messages list <jid> [--since ISO] [--limit N]
  contacts list
  groups list
  search <query> [--chat <jid>] [--since ISO]

Send:
  send text <jid|@name|+phone> <text>
  send media <jid> <path> [--caption TEXT] [--kind image|video|audio|document]

Queue:
  queue add <jid> <text> [--at ISO] [--idem KEY]
  queue list [--status pending|sent|failed|cancelled]
  queue cancel <id>
```

JID resolution for send/queue: `name@s.whatsapp.net` literal → pass through; `@name` → look up in `contacts` table; `+phone` / `123456` → normalized to `<digits>@s.whatsapp.net`.

## HTTP API

Always served over `~/.bwa/<profile>/api.sock`. Optionally also on `127.0.0.1:<port>` when the daemon is started with `--port N` — TCP requires `Authorization: Bearer <token>` where `<token>` is read from `~/.bwa/<profile>/token`.

```
GET    /v1/health
POST   /v1/messages              # {chat, text} | {chat, media:{kind,path,caption?,…}}
GET    /v1/messages?chat=&since=&limit=
GET    /v1/chats?limit=&group=&dm=&search=
GET    /v1/contacts
GET    /v1/groups
POST   /v1/queue                 # {chat, payload, scheduled_at?, idempotency_key?}
GET    /v1/queue?status=
DELETE /v1/queue/:id
GET    /v1/search?q=&chat=&since=
```

Examples:

```bash
curl --unix-socket ~/.bwa/work/api.sock http://localhost/v1/health
# {"ok":true,"connected":true}

curl --unix-socket ~/.bwa/work/api.sock http://localhost/v1/messages \
  -H content-type:application/json \
  -d '{"chat":"+62XXXXXXXXXX","text":"hi"}'
```

## Outbound queue

Every send can also go through the queue for scheduling + retries + idempotency:

```bash
bwa queue add "+62XXXXXXXXXX" "tomorrow 9am" --at 2026-05-22T09:00:00Z --idem reminder-42
```

- Worker ticks every 1s; claim pattern uses `UPDATE … RETURNING` on `outbound_queue`.
- Retry backoff: 1m, 5m, 30m, 2h, 6h, 24h. Status → `failed` after 6 attempts.
- `--idem KEY` makes re-adds idempotent (returns the existing row).

## Development

```bash
bun test            # 8 unit tests (auth state round-trip, scheduler)
bun run typecheck   # tsc --noEmit
bun run check       # biome — format + lint + fixes
bun run db:generate # drizzle-kit generate + bundle migrations for the compiled binary
bun run build       # bundle migrations + bun build --compile -> bin/bwa
```

Schema lives in `src/core/db/schema.ts`. After editing it, run `bun run db:generate` (writes a new migration file under `db/migrations/` AND refreshes `src/core/db/migrations.generated.ts` so the compiled binary applies it).

Code layout:

```
src/
  core/              # baileys adapter, auth (db-backed), drizzle schema/queries,
                     # scheduler, event sink, send/media helpers
  server/            # Bun.serve over unix socket (+ opt-in TCP w/ bearer token)
  cli/               # thin HTTP client + argv dispatcher
  daemon.ts          # daemon process entry
db/migrations/       # drizzle-kit output
scripts/             # build-time helpers
```

## Out of scope (v2+)

- Ink TUI; MCP server (stdio); webhook fan-out + SSE `/events`; in-process handler plugins.
- Cross-account queries (one DB per profile in v1).
- Encryption at rest of `auth_creds` / `auth_keys`.
- Binding TCP to anything other than `127.0.0.1`.
