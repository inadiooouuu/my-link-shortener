# intip URL shortener

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Release](https://img.shields.io/badge/release-v0.1.0-2E7D32)](https://github.com/inadiooouuu/my-link-shortener/releases/tag/v0.1.0)
[![Status](https://img.shields.io/badge/status-live-brightgreen)](https://intip.ajikkk.my.id/)

Send it a long URL and it gives back a short one. When somebody opens the short link they land on the
original page, and the visit is counted. You can see how many people clicked, point a link somewhere
else later, or delete it.

Live at <https://intip.ajikkk.my.id>. The web interface is a separate app,
[my-link-shortener-ui](https://github.com/inadiooouuu/my-link-shortener-ui). This repository is the
service behind it.

## Contents

- [What you can do with it](#what-you-can-do-with-it)
- [How it works](#how-it-works)
- [Errors](#errors)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Known limitations](#known-limitations)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

## What you can do with it

- Turn a long URL into a short one you can read out loud.
- Pick your own slug when the generated one is not memorable enough.
- Share the short link. Anyone who opens it goes straight to the original page.
- See how many people opened it, when the link was made, and where it points.
- Change where a link points without asking anyone to update the link they already have.
- Delete a link you no longer need.
- Browse everything you shortened, a page at a time.

## How it works

```mermaid
flowchart LR
  a["paste a long URL"] --> b["get a short link"]
  b --> c["share it"]
  c --> d["a reader opens it"]
  d --> e["reader lands on the original page"]
  d --> f["the visit is counted"]
  f --> g["check how many clicked"]
  b --> h["change the destination later"]
  b --> i["delete it when done"]
```

### Making a short link

You send the long URL. If you want a specific slug, you send that too. The answer contains the short
link, the slug, the destination you gave, and the time it was created.

### Sharing it

The short link works for anyone, with no account and no app. A visit answers with a redirect to the
original page, so the reader sees no intermediate screen. The visit is recorded on the way through. If
recording it fails, the redirect still happens.

### Reading the numbers

Ask about one slug and you get its destination, its click count, and when it was created. Ask for the
full list and you get your links with a cursor for the next page, so a long list arrives in readable
chunks instead of one large answer.

### Changing or removing a link

A link is not fixed once you share it. You can move it to a new destination and the short URL keeps
working for everyone who already has it. You can also delete it, which removes the slug and the record
behind it.

## Errors

When something goes wrong the answer carries a sentence for a person, a short code, and a details
object. The sentence may change wording. The code does not.

```json
{
  "error": "Slug 'launch' is already in use",
  "code": "slug_taken",
  "details": { "slug": "launch" }
}
```

| Code | Status | When you see it |
|---|---|---|
| `invalid_url` | 400 | The URL is missing or is not a full address. |
| `invalid_slug` | 400 | The slug is empty, too long, or has characters other than letters, digits, hyphen and underscore. |
| `slug_taken` | 409 | Somebody already uses that slug. |
| `not_found` | 404 | No link has that slug. |
| `misconfigured` | 500 | The service has no place to store links. This one is mine to fix, not yours. |
| `storage_failure` | 502 | The storage layer failed. The answer says nothing about the internals. |
| `internal_error` | 500 | Something unexpected happened. |

## Getting started

You need Node.js 20 or newer, pnpm, and a Cloudflare account with a domain you can attach to.

```bash
git clone git@github.com:inadiooouuu/my-link-shortener.git
cd my-link-shortener
pnpm install
pnpm run dev
```

That serves the API on port 8787 for local testing. Add `--local` after `--` to use a simulated store
instead of the real one.

When you are ready to publish:

```bash
pnpm run typecheck
pnpm run deploy
```

The deploy prints the version it released and the domain it attached.

## Configuration

Two settings matter, both in `wrangler.jsonc` (gitignored): the domain the service answers on, and
the storage namespace it writes to.

Copy the example config, create a namespace, paste its id into `wrangler.jsonc`, then deploy:

```bash
cp wrangler.example.jsonc wrangler.jsonc
pnpm wrangler kv namespace create my-link-shortener
pnpm run cf-typegen
pnpm run deploy
```

## Known limitations

- Two people clicking at the same moment can lose one click from the count.
- Changing a destination clears the expiry on that link, so a link meant to expire stays alive.
- Anyone who knows the domain can create or delete links. There is no login.
- No link can currently be given an expiry date.
- There is no automated test suite yet.

## Contributing

Open an issue before a large change, since this is a personal project. Before a pull request, run
`pnpm run typecheck`, deploy to a branch or a preview, and walk through the use cases above. Commit
subjects follow Conventional Commits, one line, no body.

## Credits

I write and maintain this repository. My GitHub handle is
[@inadiooouuu](https://github.com/inadiooouuu).

The service runs on [Cloudflare Workers](https://workers.cloudflare.com/), and the domain, storage and
certificate come from the same platform. This file follows the structure from
[How to Write a Good README](https://www.freecodecamp.org/news/how-to-write-a-good-readme-file/) by
freeCodeCamp.

## License

There is no license file yet, so the code is all rights reserved. Open an issue before you reuse it.
