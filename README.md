# intip — URL Shortener API

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Hono](https://img.shields.io/badge/Hono-4.10-E36002?logo=hono&logoColor=white)](https://hono.dev/)
[![Effect](https://img.shields.io/badge/Effect-3.22-7C3AED)](https://effect.website/)
[![Release](https://img.shields.io/badge/release-v0.1.0-2E7D32)](https://github.com/inadiooouuu/my-link-shortener/releases/tag/v0.1.0)
[![Status](https://img.shields.io/badge/status-live-brightgreen)](https://intip.ajikkk.my.id/)

A small, fast URL shortener API that runs entirely on Cloudflare Workers and stores links in
Cloudflare KV. It turns a long URL into a short slug, redirects visitors, counts clicks, and
manages the links afterwards — no database, no server, no cold-start bill.

**Live at** <https://intip.ajikkk.my.id> · **UI** at
[my-link-shortener-ui](https://github.com/inadiooouuu/my-link-shortener-ui)

---

## Table of Contents

- [Why this project exists](#why-this-project-exists)
- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack and why](#tech-stack-and-why)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [API reference](#api-reference)
- [Verification](#verification)
- [Known limitations](#known-limitations)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

---

## Why this project exists

Short links are usually one of two things: a paid service that tracks everything you paste into it,
or a tiny script that breaks the first time you look away. This is the third option — a shortener I
own end to end, whose whole behaviour fits in one file you can read in a sitting, with an error
model strict enough that a client can branch on it instead of matching English text.

It exists to answer a few questions in public:

- How little code does a useful edge API actually need? (Six API endpoints, three runtime dependencies.)
- Can failures be typed rather than thrown? Every failure is a tagged value handled in one place.
- What does a real Worker deploy cost in bytes? 114 KiB gzip, measured on every release.
- Why Cloudflare? KV, a custom domain, TLS and global routing with no infrastructure to keep alive.

A companion Svelte SPA ([my-link-shortener-ui](https://github.com/inadiooouuu/my-link-shortener-ui))
talks to this API. The worker renders no HTML: it is a JSON API plus redirects.

---

## Features

- **Create short links** — `POST /api/shorten`, with an optional custom slug (`abcd1234` by default).
- **Redirect** — `GET /:slug` answers `302` to the original URL and increments the click counter.
- **Per-link statistics** — `GET /api/stats/:slug` returns slug, destination, clicks and creation time.
- **Manage links** — update the destination (`PUT`), delete (`DELETE`), paginate through everything
  (`GET /api/links` with cursor support).
- **Typed error contract** — every failure is a tagged error mapped to one HTTP status and one stable
  `code` (`invalid_url`, `slug_taken`, `not_found`, …). Clients branch on `code`, never on prose.
- **Failures never leak internals** — storage errors return `502 storage_failure` with no stack trace
  and no KV message in the body.
- **Reverse lookup key** — a hashed `reverse:<hash>` key maps a destination back to its slug, with the
  same TTL as the link.
- **Custom domain** — deployed on `intip.ajikkk.my.id` with an automatically provisioned certificate.
- **No build tooling beyond wrangler** — `wrangler deploy` bundles TypeScript directly.

---

## How it works

```
client
  │
  ├─ POST /api/shorten ─────────┐
  ├─ GET  /api/stats/:slug ─────┤
  ├─ GET  /api/links ───────────┤        ┌───────────────────────────┐
  ├─ PUT  /api/url/:slug ───────┼──────► │ Hono router               │
  ├─ DELETE /api/url/:slug ─────┤        └─────────────┬─────────────┘
  └─ GET  /:slug ───────────────┘                      │
                                                       ▼
                                        ┌──────────────────────────────┐
                                        │ handler: decode → run → reply│  Effect pipeline
                                        │ service: domain rules       │
                                        │ repository: KV reads/writes │
                                        └──────────────┬───────────────┘
                                                       │
                              ┌────────────────────────┴───────────────────┐
                              ▼                                            ▼
                   ┌───────────────────┐                     ┌────────────────────────┐
                   │ KV  url:<slug>    │                     │ KV  reverse:<hash>     │
                   │ {id, slug, clicks}│                     │ <slug>                 │
                   └───────────────────┘                     └────────────────────────┘
```

Failures travel as values, not exceptions: the repository raises `StorageFailure`, the service raises
`SlugTaken` / `LinkNotFound`, and `ErrorPresenter` — the only place a status code is chosen — turns any
of them into `{ error, code, details }`.

```
src/
├── index.ts                        Hono app, middleware, CORS
├── routes/
│   ├── index.ts                    route table + GET / service index
│   └── url/index.ts                endpoint definitions (path, method, handler)
├── handlers/url/index.ts           one Effect pipeline per endpoint
├── services/url/index.ts           domain rules: slug generation, click counting
├── repositories/url/
│   ├── index.ts                    factory
│   └── url-kv.repository.ts        the only code that touches KV
├── models/url/                     Url entity + record types
├── schemas/url/index.ts            zod validation for bodies and params
├── middleware/common.middleware.ts last-resort error + request log
├── shared/
│   ├── http/errors.ts              Data.TaggedError classes
│   ├── http/presenter.ts           tag → status/code/body
│   ├── http/reply.ts               runs an Effect and writes the response
│   └── constants/index.ts          public hostname
└── types/index.d.ts                Bindings
```

---

## Tech stack and why

| Choice | Why |
|---|---|
| **Cloudflare Workers** | Global execution, no server to patch, KV and custom domains in the same platform. A request that never touches KV costs microseconds. |
| **Hono** | A thin router over the platform's own `Request`/`Response`. ~18 KiB gzip for a full app; no runtime to boot. |
| **Effect (3.22)** | Gives every failure a type and a tag, so handlers compose without `try/catch` and the HTTP mapping stays exhaustive. Imported by deep path only (`effect/Effect`, `effect/Data`) — the barrel import triples the bundle. |
| **Cloudflare KV** | Links are read far more than written, and KV is a global read cache. Two keys per link (`url:<slug>`, `reverse:<hash>`). |
| **zod** | Input validation belongs at the boundary, next to the request. zod keeps the schema in one line per rule. |
| **nanoid** | 8-character default slugs from a cryptographically strong alphabet, one dependency, no crypto plumbing. |
| **wrangler + tsc** | Deploy and typecheck, nothing else. `minify: true` keeps the uploaded bundle at 114 KiB gzip. |

---

## Getting started

### Prerequisites

- **Node.js 20+** (developed on 22)
- **pnpm** (developed on 12) — `npm` works too, adjust the commands
- A **Cloudflare account** with a zone you can attach a Worker to
- `wrangler` logs in on first use (`pnpm wrangler login`)

### Install

```bash
git clone git@github.com:inadiooouuu/my-link-shortener.git
cd my-link-shortener
pnpm install
```

### Run locally

```bash
pnpm run dev          # wrangler dev — local workerd, http://localhost:8787
```

`pnpm run dev -- --local` runs against a simulated KV namespace instead of the real one. Without
`--local`, writes go to the namespace declared in `wrangler.jsonc`.

### Typecheck

```bash
pnpm run typecheck    # tsc --noEmit, strict, zero errors expected
```

### Deploy

```bash
pnpm run deploy       # wrangler deploy
```

Wrangler prints the bundle size, the bound KV namespace and the custom domain it attached. No build
step precedes it: wrangler bundles `src/index.ts` directly.

### Regenerate binding types

After changing `wrangler.jsonc`, refresh the generated type declarations:

```bash
pnpm run cf-typegen   # wrangler types --env-interface CloudflareBindings
```

---

## Configuration

Everything lives in `wrangler.jsonc`:

| Key | Value | Meaning |
|---|---|---|
| `name` | `my-link-shortener` | Worker name. |
| `main` | `./src/index.ts` | Entry point; wrangler bundles it. |
| `compatibility_date` | `2025-08-03` | Runtime behaviour pin. |
| `minify` | `true` | Minify the uploaded bundle (154.70 → 114.48 KiB gzip). |
| `routes[0]` | `intip.ajikkk.my.id`, `custom_domain: true` | Cloudflare creates the DNS record and certificate. A plain route pattern would **not** create DNS, and the host would stay unreachable. |
| `kv_namespaces[0].binding` | `MY_SHORTENER_APP` | Name used as `c.env.MY_SHORTENER_APP`. |
| `kv_namespaces[0].id` | *(your namespace id)* | From `pnpm wrangler kv namespace list`. |
| `kv_namespaces[0].remote` | `true` | Local dev talks to the real namespace. Drop it to always simulate. |

Setting up from scratch:

```bash
pnpm wrangler kv namespace create my-link-shortener
# copy the printed id into wrangler.jsonc, then:
pnpm run cf-typegen
pnpm run deploy
```

---

## API reference

Base URL: `https://intip.ajikkk.my.id` · all bodies are JSON · CORS is open (`*`).

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/` | Service index: name, status, endpoint list. |
| `POST` | `/api/shorten` | Create a short link. `201`. |
| `GET` | `/api/stats/:slug` | Clicks and metadata for one slug. `200`. |
| `GET` | `/api/links` | List links. `?limit=` (default 100) and `?cursor=`. `200`. |
| `PUT` | `/api/url/:slug` | Change a link's destination. `200`. |
| `DELETE` | `/api/url/:slug` | Delete a link. `200`. |
| `GET` | `/:slug` | Redirect to the destination. `302`. |

### Create a short link

```bash
curl -X POST https://intip.ajikkk.my.id/api/shorten \
  -H 'content-type: application/json' \
  -d '{"url":"https://example.com/a/very/long/path","custom_slug":"launch"}'
```

```json
{
  "short_url": "https://intip.ajikkk.my.id/launch",
  "slug": "launch",
  "original_url": "https://example.com/a/very/long/path",
  "created_at": "2026-12-29T09:18:28.201Z"
}
```

`custom_slug` is optional (3–50 characters, letters, digits, `-`, `_`). Without it you get an
8-character nanoid. `url` must be an absolute URL.

### Redirect

```bash
curl -i https://intip.ajikkk.my.id/launch
# HTTP/2 302
# location: https://example.com/a/very/long/path
```

The click counter is incremented on the way through. A failed counter write never blocks the redirect.

### Statistics, listing, update, delete

```bash
curl https://intip.ajikkk.my.id/api/stats/launch
# {"slug":"launch","original_url":"...","clicks":1,"created_at":"..."}

curl 'https://intip.ajikkk.my.id/api/links?limit=10'
# {"records":[{...,"short_url":"https://intip.ajikkk.my.id/launch"}],"cursor":"..."}

curl -X PUT https://intip.ajikkk.my.id/api/url/launch \
  -H 'content-type: application/json' -d '{"url":"https://example.com/new-destination"}'

curl -X DELETE https://intip.ajikkk.my.id/api/url/launch
# {"message":"Short URL deleted successfully"}
```

### Errors

Every error body has the same shape. `error` is a human message and may change; `code` is the stable
handle.

```json
{
  "error": "Slug 'launch' is already in use",
  "code": "slug_taken",
  "details": { "slug": "launch" }
}
```

| `code` | Status | When |
|---|---|---|
| `invalid_url` | 400 | `url` missing or not an absolute URL |
| `invalid_slug` | 400 | slug empty, too long, or contains invalid characters |
| `slug_taken` | 409 | the custom slug already exists |
| `not_found` | 404 | no link for that slug |
| `misconfigured` | 500 | the KV binding is missing |
| `storage_failure` | 502 | KV read or write failed |
| `internal_error` | 500 | unhandled failure (logged, never detailed to the client) |

Tags live in `src/shared/http/errors.ts`; the mapping is a single exhaustive table in
`src/shared/http/presenter.ts`.

---

## Verification

There is **no automated test suite yet** — that is the biggest gap in this repo. What exists today is
a manual contract matrix plus a typecheck, run before every release:

```bash
pnpm run typecheck                 # must print nothing
pnpm run deploy
```

```bash
H=https://intip.ajikkk.my.id
curl -s -X POST $H/api/shorten -H 'content-type: application/json' \
  -d '{"url":"https://example.com/live","custom_slug":"livetest"}' -w '\n%{http_code}\n'  # 201
curl -s -X POST $H/api/shorten -H 'content-type: application/json' \
  -d '{"url":"nope"}' -w '\n%{http_code}\n'                                              # 400 invalid_url
curl -s -X POST $H/api/shorten -H 'content-type: application/json' \
  -d '{"url":"https://example.com/live","custom_slug":"livetest"}' -w '\n%{http_code}\n'  # 409 slug_taken
curl -s -o /dev/null -w '%{http_code}\n' $H/livetest                                     # 302
curl -s $H/api/stats/livetest -w '\n%{http_code}\n'                                      # 200
curl -s $H/api/stats/no-such-slug -w '\n%{http_code}\n'                                  # 404 not_found
curl -s "$H/api/links?limit=1" -w '\n%{http_code}\n'                                     # 200
curl -s -X DELETE $H/api/url/livetest -w '\n%{http_code}\n'                              # 200
```

Bundle and behaviour are re-measured on every release with
`pnpm wrangler deploy --dry-run` (gzip size) and `pnpm wrangler deployments list` (live version).

---

## Known limitations

Documented on purpose — these are real, not hypothetical:

- **`incrementClicks` is read-modify-write on KV.** Two clicks within the same write window can
  overwrite each other. A counter needs a Durable Object or a write-behind queue.
- **`update()` drops `expirationTtl`.** An expiring link becomes permanent after a destination update.
- **No authentication** on `POST`, `PUT`, `DELETE`. Anyone who knows the host can create or delete links.
- **`expires_at` is never set** by any endpoint; the TTL path in the repository is unused.
- **No tests.** Verification is the curl matrix above.
- **One KV namespace, no sharding** — fine at this scale, not at millions of keys.

---

## Contributing

Issues and pull requests are welcome. This is a personal project, so please open an issue before a
large change.

- Keep the error contract stable: new failures get a tag in `src/shared/http/errors.ts` **and** a row in
  the `ErrorPresenter` table — TypeScript will refuse to compile until both exist.
- Import Effect by deep path (`effect/Effect`, `effect/Data`). Never `from "effect"`.
- No `try/catch` in handlers or services; failures belong in the error channel.
- Run `pnpm run typecheck` and the curl matrix before opening a PR.
- Commits follow Conventional Commits, subject line only.

---

## Credits

Built and maintained by **[@inadiooouuu](https://github.com/inadiooouuu)**.

Standing on the shoulders of:

- [Cloudflare Workers docs](https://developers.cloudflare.com/workers/) — runtime, KV, custom domains
- [Hono](https://hono.dev/) — router and middleware
- [Effect](https://effect.website/) — typed errors and pipelines
- [wrangler](https://developers.cloudflare.com/workers/wrangler/) — bundling, deploy, type generation
- [shields.io](https://shields.io/) — the badges above
- [How to Write a Good README](https://www.freecodecamp.org/news/how-to-write-a-good-readme-file/)
  (freeCodeCamp) — the structure this file follows

---

## License

No license file yet. Until one is added, the code is **all rights reserved** — please open an issue
before reusing it. If you want permissive reuse, [MIT](https://choosealicense.com/licenses/mit/) is
the intended direction.
