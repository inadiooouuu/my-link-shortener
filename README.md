# intip URL shortener API

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Hono](https://img.shields.io/badge/Hono-4.10-E36002?logo=hono&logoColor=white)](https://hono.dev/)
[![Effect](https://img.shields.io/badge/Effect-3.22-7C3AED)](https://effect.website/)
[![Release](https://img.shields.io/badge/release-v0.1.0-2E7D32)](https://github.com/inadiooouuu/my-link-shortener/releases/tag/v0.1.0)

A URL shortener that runs on Cloudflare Workers and keeps its links in Cloudflare KV. You send it a
long URL, it gives you a short slug you can share. Visiting the slug redirects the reader to the
original destination and adds one to the click count. There is no database and no server process to
keep running.

Live at <https://intip.ajikkk.my.id>. The web interface is a separate Svelte app,
[my-link-shortener-ui](https://github.com/inadiooouuu/my-link-shortener-ui). This repository is the API
only, so it returns JSON and redirects, never HTML.

## Contents

- [What it does and why I built it](#what-it-does-and-why-i-built-it)
- [Features](#features)
- [How it works](#how-it-works)
- [What it is built with](#what-it-is-built-with)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Errors](#errors)
- [Checking that a build works](#checking-that-a-build-works)
- [Known limitations](#known-limitations)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

## What it does and why I built it

Most shorteners are either a paid service that records every link you paste into it, or a weekend
script that stops working when one dependency changes. I wanted a third option. I wanted a shortener I
control, small enough to read in one sitting, and with failures a client can branch on instead of
guessing from an English sentence.

Three constraints shaped the code.

The worker keeps no HTML. All presentation lives in the Svelte app, so the worker stays a JSON API and
a redirect. This also removed a second rendering stack, about 14 KiB of gzip, and a Vite build step that
was doing nothing.

Every failure is a value with a tag, not an exception. The repository raises a storage failure, the
service raises a missing link or a taken slug, and one presenter turns any of them into a status code
and a stable error code. A handler cannot invent a status code, and TypeScript refuses to compile a new
failure that has no mapping.

The whole deploy is one wrangler command. Wrangler bundles the TypeScript entry point itself, so there
is no build pipeline in front of it.

## Features

- Create a short link from any absolute URL. You can supply your own slug or let the worker generate an
  8 character one.
- Redirect on visit and count the click. A failed counter write never blocks the redirect.
- Read the statistics for one link: destination, click count, creation time.
- Change where an existing link points, delete a link, and page through the full list.
- Get a machine readable error code on every failure, with a human message alongside it.
- Keep storage details out of responses. A KV failure returns a 502 with a code and no stack trace.
- Deploy on a custom domain, with the DNS record and certificate created by Cloudflare.

## How it works

```mermaid
flowchart LR
  client["client"] -->|"JSON request or a short link"| router["Hono router"]
  subgraph worker["Cloudflare Worker"]
    router --> handler["handler<br/>decode, run, reply"]
    handler --> service["service<br/>slug rules, click counting"]
    service --> repo["repository<br/>the only code that touches KV"]
  end
  repo --> url[("KV url:slug<br/>record and clicks")]
  repo --> reverse[("KV reverse:hash<br/>slug for a destination")]
  handler -.->|"tagged error"| presenter["ErrorPresenter"]
  presenter -.->|"status code and code field"| client
```

A request enters the router, which hands it to a handler. The handler decodes the body or the path with
zod, then runs an Effect pipeline. The service applies the rules and calls the repository, and the
repository makes the KV call. A successful result goes back as JSON, and a redirect goes back as a 302.

Failures travel as values the whole way. The repository turns a thrown KV error into a storage failure
tag. The service adds a missing link or a taken slug tag. The handler passes the tag to the presenter,
which owns the only table that maps a tag to an HTTP status. The response body always carries a human
message, a stable code, and a details object.

Two KV keys back each link. `url:slug` holds the record. `reverse:hash` maps a destination back to its
slug, and it carries the same expiry as the link. Reads dominate writes here, and KV serves reads from
the edge cache nearest the reader.

## What it is built with

| Choice | Why |
|---|---|
| Cloudflare Workers | Global execution with no server to patch. KV and custom domains sit on the same platform. |
| Hono | A thin router over the platform's own Request and Response objects. It adds 17.77 KiB gzip to an app with five routes. |
| Effect 3.22 | Puts every failure in the type signature. Handlers compose without try and catch. Imported by deep path, since a barrel import from `effect` made the bundle 11 times larger in my measurement. |
| Cloudflare KV | Links are read far more often than written. KV keeps each value in a global edge cache. |
| zod 4 | Input validation sits next to the request, one line per rule. |
| nanoid 5 | The default slugs come from a strong random source, with no crypto plumbing in this repo. |
| wrangler and tsc | Deploy and typecheck. `minify` is on, which took the upload from 154.70 KiB to 114.48 KiB gzip. |

## Getting started

You need Node.js 20 or newer, pnpm, and a Cloudflare account with a zone you can attach a Worker to.
Wrangler asks you to log in the first time it talks to the API.

```bash
git clone git@github.com:inadiooouuu/my-link-shortener.git
cd my-link-shortener
pnpm install
```

Run it on the local workerd runtime:

```bash
pnpm run dev
```

Wrangler serves it on port 8787. Add `--local` after `--` to simulate the KV namespace instead of
writing to the real one.

Check the types and deploy:

```bash
pnpm run typecheck
pnpm run deploy
```

The typecheck runs `tsc --noEmit` with strict mode on and should print nothing. The deploy prints the
bundle size, the KV binding, and the custom domain it attached.

## Configuration

Everything sits in `wrangler.jsonc`.

| Key | Value | What it does |
|---|---|---|
| `name` | `my-link-shortener` | The Worker name. |
| `main` | `./src/index.ts` | The entry point. Wrangler bundles it. |
| `compatibility_date` | `2025-08-03` | Pins runtime behaviour. |
| `minify` | `true` | Minifies the upload. |
| `routes[0].pattern` | `intip.ajikkk.my.id` | The hostname to serve. |
| `routes[0].custom_domain` | `true` | Makes Cloudflare create the DNS record and certificate. A plain route pattern creates neither, and the host then stays unreachable. |
| `kv_namespaces[0].binding` | `MY_SHORTENER_APP` | The name available on the request context. |
| `kv_namespaces[0].id` | your namespace id | Comes from the KV namespace list. |
| `kv_namespaces[0].remote` | `true` | Sends local development to the real namespace. |

To set this up on another account, create a namespace, paste its id into the file, regenerate the
binding types, then deploy.

```bash
pnpm wrangler kv namespace create my-link-shortener
pnpm run cf-typegen
pnpm run deploy
```

`cf-typegen` rewrites `worker-configuration.d.ts` from the config. Run it after any change to a binding,
because that file is what gives the code its KV types.

## Errors

Every error body has the same shape. The `error` field is a sentence written for a person and may
change. The `code` field is the stable value to branch on.

```json
{
  "error": "Slug 'launch' is already in use",
  "code": "slug_taken",
  "details": { "slug": "launch" }
}
```

| Code | Status | When it happens |
|---|---|---|
| `invalid_url` | 400 | The URL is missing or is not absolute. |
| `invalid_slug` | 400 | The slug is empty, too long, or has characters outside letters, digits, hyphen and underscore. |
| `slug_taken` | 409 | Your custom slug already exists. |
| `not_found` | 404 | No link uses that slug. |
| `misconfigured` | 500 | The KV binding is missing from the environment. |
| `storage_failure` | 502 | A KV read or write failed. The body carries no internal detail. |
| `internal_error` | 500 | Something unhandled reached the last-resort middleware. |

The tags are in `src/shared/http/errors.ts`. The table is in `src/shared/http/presenter.ts`. Add a tag
without a row and the build stops.

## Checking that a build works

There is no automated test suite yet. That is the largest gap in this repository, and it is first on the
list below. What I do run before each release is this.

1. `pnpm run typecheck` prints nothing.
2. `pnpm run deploy` succeeds, and wrangler reports the version id.
3. Against the live host I create a link with a custom slug, then visit it and confirm a 302 to the
   destination. I read the statistics and the click count goes up by one.
4. I repeat the create with the same slug and expect a 409 with `slug_taken`. I create one with a
   malformed URL and expect a 400 with `invalid_url`. I read the statistics for a slug that does not
   exist and expect a 404 with `not_found`.
5. I page the list, confirm the new link appears, delete it, and confirm the statistics answer 404.
6. `pnpm wrangler deployments list` shows the new version at 100 percent.

`pnpm wrangler deploy --dry-run` reports the gzip size, which I record in the release notes so a size
regression is visible.

## Known limitations

These are real and unfixed.

- The click counter reads the record, adds one, and writes it back. Two clicks that land inside the same
  window can overwrite each other. A correct counter needs a Durable Object or a write-behind queue.
- Updating a destination writes the record without its expiry, so a link that was meant to expire
  becomes permanent.
- Nothing authenticates the write operations. Anyone who knows the host can create and delete links.
- No endpoint sets an expiry, so the TTL path in the repository is unused.
- No tests.
- One KV namespace, no sharding. Fine for thousands of keys, not for millions.

## Contributing

Open an issue before a large change, since this is a personal project.

- A new failure needs a tag in the errors file and a row in the presenter table. The compiler enforces
  both.
- Import Effect by deep path. A barrel import from `effect` inflates the bundle.
- Handlers and services carry no try and catch. Failures belong in the error channel.
- Run the typecheck and the manual pass above before you open a pull request.
- Commit subjects follow Conventional Commits, one line, no body.

## Credits

I write and maintain this repository. My GitHub handle is
[@inadiooouuu](https://github.com/inadiooouuu).

This repository uses documentation and tools written by other people:

- [Cloudflare Workers](https://developers.cloudflare.com/workers/) for the runtime, KV and custom domains
- [Hono](https://hono.dev/) for the router and middleware
- [Effect](https://effect.website/) for typed errors and pipelines
- [wrangler](https://developers.cloudflare.com/workers/wrangler/) for bundling, deploy and type generation
- [shields.io](https://shields.io/) for the badges
- [How to Write a Good README](https://www.freecodecamp.org/news/how-to-write-a-good-readme-file/) from
  freeCodeCamp, for the structure of this file

## License

There is no license file yet, so the code is all rights reserved. Open an issue before you reuse it. If
you want permissive reuse, MIT is the direction I intend to take.
