# ADOPTION PLAN — drop the worker's JSX, add typed Effect errors, split routes by feature

Status: **proposal**, nothing implemented yet.
Scope: `my-link-shortener` (Cloudflare Worker). Touches `my-personal-shortener-ui` only in Phase 4.
Branch suggested: `refactor/effect-features`.

---

## 1. Why

Three problems, in order of how much they cost you today:

1. **The worker renders HTML nobody loads.** `src/renderer.tsx` (Hono JSX + `vite-ssr-components`)
   exists to SSR a page shell, but the UI is a Svelte SPA on Vercel and `GET /` answers 404.
   So the worker carries a second presentation stack, a Vite build step, and two extra
   dependencies for zero rendered output.
2. **Errors are strings, not types.** `src/handlers/url/index.ts` has 6 handlers, each with its
   own `try/catch`, each mapping arbitrary `Error.message` to a different status (400 in some,
   500 in others). Nothing is checkable: the client can only match on English text, and
   `CommonMiddleware.error` leaks `error.message` to callers.
3. **Everything is one feature.** `routes/url`, `handlers/url`, `services/url`,
   `repositories/url`, `models/url`, `schemas/url` — six folders named "url" containing two
   unrelated concerns (link management and public redirects), and `getRepository(c)` repeated
   five times with the same null-guard.

---

## 2. Measured baseline (this machine, 2026-12-29)

Bundle sizes are `wrangler deploy --dry-run` "Total Upload" unless marked otherwise.

| What | raw | gzip |
|---|---|---|
| Deployed worker today (via Vite build) | 197.76 KiB | **41.73 KiB** |
| Same `src/`, bundled by wrangler directly, JSX renderer included | 608.72 KiB | 98.23 KiB |
| Same, JSX renderer removed | 543.11 KiB | **84.10 KiB** |
| Hono-only toy app, 5 routes + cors | 71.49 KiB | 17.77 KiB |
| Hono + Effect (barrel `from "effect"`) + Schema | 967.80 KiB | 204.62 KiB |
| Hono + Effect (**deep** `effect/Effect`, `effect/Schema`, `effect/Data`) + Schema | 241.97 KiB | **55.33 KiB** |

Facts that drive decisions:

- Removing JSX is worth ~14 KiB gzip in a wrangler-only pipeline (~14%), and deletes 2 deps
  plus the whole `vite build` stage. The win is architectural more than bytewise.
- **Effect costs ~3.1x gzip on a toy app** with deep imports, and **11.5x if you import from the
  `effect` barrel** — esbuild cannot tree-shake the barrel here. Deep imports are mandatory.
- Effect sizes were measured with `effect@4.2.2`. The UI currently pins `effect@^3.21.2`.

---

## 3. Decisions to settle before Phase 1

| # | Decision | Recommendation |
|---|---|---|
| D1 | Effect major for the worker | **Match the UI's major** (3.21.x) so one mental model and one error-tag style across both repos. Re-measure the size budget on the real app in Phase 0 (my numbers are v4). |
| D2 | Keep `zod` or move to `effect/Schema` | **Move to `effect/Schema`.** It removes `zod`, and it also deletes the `UrlRecord \| UrlRecordDTO` duality in `src/models/url/type.d.ts` by decoding at the KV boundary. Keeping both is two validators for one job. |
| D3 | What `GET /` should do | **302 to the Svelte UI** (fill in the Vercel URL). No HTML from the worker. If you must serve something, it belongs in the UI repo. |
| D4 | Do the JSX/renderer files move to the UI repo? | **No — delete them.** The Svelte app is already the UI; there is nothing to port. Copying `renderer.tsx` into the UI repo would add a second HTML shell next to `index.html`. |

---

## 4. Target layout (feature-based)

```
src/
  features/
    links/
      links.api.ts          # Endpoint specs: method + path + decode + run
      links.handlers.ts     # Effect pipelines (one per operation)
      links.service.ts      # class LinksService — pure domain, no KV
      links.repository.ts   # class KvLinksRepository — the only KV caller
      links.schemas.ts      # effect/Schema codecs (body, params, record)
      links.errors.ts       # Data.TaggedError classes
      index.ts              # export const linksRoutes = [...]
    redirect/
      redirect.api.ts
      redirect.handlers.ts
      redirect.service.ts
      index.ts
  shared/
    http/
      endpoint.ts           # class Endpoint<A, E, R> — decode → run → respond
      presenter.ts          # class ErrorPresenter — DomainError → Response
      errors.ts             # shared tags: BindingMissing, StorageFailure, ...
      types.ts              # ApiErrorBody, DomainError union
    kv/
      kv.layer.ts           # Layer building the repository from env
  app.ts                    # Hono app, mounts every feature's route array
  index.ts                  # export default
```

Adding a feature = new folder + one line in `app.ts`. No more "url" prefix on six directories.

---

## 5. Typed error model

### 5.1 Tags (one class per failure, no string messages in the type system)

```ts
// features/links/links.errors.ts
import { Data } from "effect";

export class InvalidUrl   extends Data.TaggedError("InvalidUrl")<{ readonly input: string; readonly reason: string }> {}
export class InvalidSlug  extends Data.TaggedError("InvalidSlug")<{ readonly slug: string; readonly reason: string }> {}
export class SlugTaken    extends Data.TaggedError("SlugTaken")<{ readonly slug: string }> {}
export class LinkNotFound extends Data.TaggedError("LinkNotFound")<{ readonly slug: string }> {}
export class StorageFailure extends Data.TaggedError("StorageFailure")<{
  readonly op: "get" | "put" | "delete" | "list";
  readonly cause: unknown;
}> {}
```

`shared/http/errors.ts` holds the cross-feature ones: `BindingMissing` (KV binding absent).

### 5.2 One mapping table, exhaustively checked

`ErrorPresenter` is the only place a status code is chosen. The `never` assignment makes a new
error tag a compile error until it is mapped.

```ts
// shared/http/presenter.ts
type Mapped = { status: ContentfulStatusCode; code: string; message: (e: DomainError) => string };

export class ErrorPresenter {
  private static readonly table: { [K in DomainError["_tag"]]: Mapped } = {
    InvalidUrl:     { status: 400, code: "invalid_url",    message: (e) => e.reason },
    InvalidSlug:    { status: 400, code: "invalid_slug",   message: (e) => e.reason },
    SlugTaken:      { status: 409, code: "slug_taken",     message: (e) => `Slug '${e.slug}' is already in use` },
    LinkNotFound:   { status: 404, code: "not_found",      message: (e) => `No link for '${e.slug}'` },
    BindingMissing: { status: 500, code: "misconfigured",  message: () => "Storage binding is missing" },
    StorageFailure: { status: 502, code: "storage_failure",message: () => "Storage is unavailable" },
  };

  static toResponse(c: Context, error: DomainError): Response { /* lookup + c.json(body, status) */ }
}
```

### 5.3 Wire format stays backward compatible

The UI's `HttpError` reads `error` and `details` today (`src/shared/api/api.ts`), so `error`
stays a human message; `code` is additive and becomes the stable machine handle.

```json
{ "error": "Slug 'abc' is already in use", "code": "slug_taken", "details": { "slug": "abc" } }
```

No handler may ever return `cause`, stack traces or `error.message` from KV/network failures.
`CommonMiddleware.error` becomes a last-resort 500 with `code: "internal_error"` and no message.

---

## 6. Class-based utilities (the three that earn their place)

### 6.1 `Endpoint<A, E, R>` — kills 6 copies of decode/try/catch/respond

Advanced-TS bits: generic over success/error/environment, `Effect` three-parameter typing,
inferred `A` from the decoder, `satisfies` on the spec table.

```ts
export class Endpoint<A, E extends DomainError, R> {
  constructor(
    private readonly spec: {
      readonly method: "GET" | "POST" | "PUT" | "DELETE";
      readonly path: string;
      readonly status: ContentfulStatusCode;
      readonly decode: (c: Context) => Effect.Effect<A, E>;
      readonly run: (input: A) => Effect.Effect<unknown, E, R>;
    },
  ) {}

  register(app: Hono<Bindings>): void {
    app.on(this.spec.method, this.spec.path, async (c) => {
      const program = this.spec.decode(c).pipe(
        Effect.flatMap(this.spec.run),
        Effect.provide(KvLayer.from(c.env)),
        Effect.match({
          onFailure: (e) => ErrorPresenter.toResponse(c, e),
          onSuccess: (body) => c.json(body, this.spec.status),
        }),
      );
      return Effect.runPromise(program);
    });
  }
}
```

`LinksRepository` becomes a `Context.Tag` with a `Layer` built from `env`. That is what removes
the repeated `getRepository(c)` + `if (!repository) return 500`, and it makes handlers testable
with a fake Layer and no KV at all.

### 6.2 `ErrorPresenter` — already shown; static table + exhaustive `switch`.

### 6.3 `KvLinksRepository` — stays a class (KV is a technical boundary), but:

- Every KV call goes through one private helper that maps throws to `StorageFailure`
  (`Effect.tryPromise`), so no `try/catch` leaks upward.
- Records are decoded with `Schema.decodeUnknown(UrlRecordSchema)` on read, so a corrupt KV value
  becomes a typed `StorageFailure` instead of a half-typed object.
- `Url.toJson`/`Url.toRecord` with their four `typeof === "string"` branches get deleted: encode
  once (`Schema.encode`), decode once. `models/url/type.d.ts`'s DTO/domain split collapses.

---

## 7. Routes and handlers split by feature

| Feature | Endpoints | Why it stands alone |
|---|---|---|
| `links` | `POST /api/shorten`, `GET /api/stats/:slug`, `GET /api/links`, `PUT /api/url/:slug`, `DELETE /api/url/:slug` | Management surface: validated bodies, JSON responses, errors worth mapping per tag. |
| `redirect` | `GET /:slug` | Hot path: no JSON on success, must never 500, click counter is fire-and-forget. |
| `health` (optional) | `GET /healthz` | Deploy smoke test without touching KV. |

Each feature exports a `readonly` array of `Endpoint` instances; `app.ts` mounts them in order,
with `redirect` last (its `/:slug` is greedy).

`redirect` deserves its own handler because its failure policy differs: on `StorageFailure` it
returns 503 with `Retry-After`, and a failed `incrementClicks` must not block the 302.

---

## 8. Phases

Every phase ends deployable. Do not start a phase before the previous one's DoD is checked.

### Phase 0 — Baseline + size spike (½ day)
- Record: current deploy output, `curl` matrix output, `wrangler deployments list`.
- Branch: add `effect` (+ `effect/Schema`) with deep imports, keep behaviour, bundle, record the
  size, then discard or keep per D1.
- **DoD:** the size table above is replaced with real numbers for *this* app, and D1/D2 are
  answered in writing. **Gate:** worker stays ≤ 80 KiB gzip, else Effect is limited to the
  error layer only (tags + presenter, no `Schema`).

### Phase 1 — Move presentation out of the worker (½ day)
- Delete `src/renderer.tsx`, `src/style.css`; drop `app.use(renderer)` from `src/index.ts`.
- Remove deps: `vite-ssr-components`, `@cloudflare/vite-plugin`, `vite`; drop `build`/`preview`
  scripts. `deploy` becomes `wrangler deploy` (wrangler bundles `src/index.ts` natively).
- `GET /` → `302` to the UI URL (D3).
- Update `SETUP.md`, `API_CONTRACT.md` (it still says `intip.ajiahmad.my.id`), `README.md`.
- **DoD:** `npm run deploy` green; `curl -I /` → `302`; `curl /api/links` → `200`;
  `wrangler deploy --dry-run` reports less gzip than the 98.23 KiB baseline (same pipeline).

### Phase 2 — Typed error layer (1 day)
- Add `Data.TaggedError` classes, `ErrorPresenter` table, `ApiErrorBody` type.
- Replace `zod` with `effect/Schema` for bodies/params/records (D2); delete `zod`.
- Every handler returns `Effect<Body, DomainError>`; no `try/catch` in handlers.
- Delete the message leak in `CommonMiddleware.error`.
- **DoD:** tests cover the mapping table 1:1 (6 tags → 6 status/code pairs) and the decode
  failures; `curl` matrix for: bad URL, taken slug, unknown slug, missing binding (dev), happy
  paths; no response body contains `cause`/stack/message-from-KV. UI keeps working unchanged.

### Phase 3 — Feature split + class utilities (1 day)
- Introduce `Endpoint`, `Context.Tag` repository, `LinksService`, `RedirectService`.
- Cut over routes; delete `src/{handlers,routes,services,repositories,models,schemas,middleware}`.
- **DoD:** identical `curl` matrix; each handler body ≤ 15 lines; `tsc --noEmit` strict green;
  handler tests run against a fake Layer with no KV binding.

### Phase 4 — Typed contract with the UI (½ day)
- Export the route type from `src/app.ts`, consume it in the UI (`hono/client` `hc<App>` or a
  generated `api-types.ts`); delete the hand-written response interfaces in
  `src/shared/api/api.ts`; make `code` a union so the UI can `catchTag` instead of matching text.
- **DoD:** UI `npm run build` + `svelte-check` green; no duplicated response types remain.

### Phase 5 — Docs + fresh-clone proof (¼ day)
- **DoD:** `git clone` → `pnpm i` → `pnpm deploy` works from the docs alone; `API_CONTRACT.md`
  documents every `code` value.

Total: ~3.75 days.

---

## 9. Risks and things this plan deliberately does not fix

| Risk | Mitigation |
|---|---|
| Effect bloats the worker 3x | Hard budget ≤ 80 KiB gzip in Phase 0; deep imports enforced by an ESLint `no-restricted-imports` rule on `'effect'`. |
| Effect v3 vs v4 split across repos | D1: one major, written into both `package.json`s. |
| `effect/Schema` at the KV boundary is slower than raw JSON parse | Fine at this scale; if it ever matters, decode only `get`, not `list`. |
| Behaviour change in error bodies | `error` field stays a human message, `code` is additive — the deployed UI keeps working. |
| Losing static assets from the worker | Nothing served today is needed by the SPA (it has its own `public/`). |

**Out of scope, but logged as real defects:**
- `incrementClicks` is read-modify-write on KV — concurrent clicks lose counts. Needs Durable
  Objects or a write-behind counter; not fixed by this refactor.
- `update()` drops `expirationTtl`, so an expiring link becomes permanent after an update.
- No auth on `POST`/`PUT`/`DELETE`.
- `expires_at` is never set by any endpoint.

---

## 10. Definition of done (whole plan)

1. The worker ships no HTML, no JSX, no Vite: `wrangler deploy` alone.
2. No handler contains `try/catch`; every failure is a tagged class mapped in one table.
3. Feature folders `links`, `redirect` own their own routes, handlers, service, repository, errors.
4. Bundle and startup time recorded before/after; gzip ≤ 80 KiB.
5. `curl` matrix + handler tests green; deploy verified on `intip.ajikkk.my.id`.
6. Both repos pin the same Effect major and share one response contract.
