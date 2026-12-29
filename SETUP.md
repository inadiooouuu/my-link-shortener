# Setup & Deployment Guide

This guide walks you through setting up, running locally, and deploying the Link Shortener application to Cloudflare Workers.

---

## Prerequisites

Before starting, ensure you have the following installed:
- **Node.js** (v18 or higher recommended)
- **pnpm** (preferred package manager for this repository)

---

## 1. Local Development Setup

Follow these steps to install dependencies and run the local development server:

### Install Dependencies
```bash
pnpm install
```

### Run the Dev Server
Start the local development server:
```bash
pnpm run dev
```
The server will start via `wrangler dev` (local Worker emulation).

---

## 2. Cloudflare Integration & Deployment

This application is built as a Cloudflare Worker using Wrangler.

### Step A: Authenticate with Cloudflare
Log in to your Cloudflare account via the Wrangler CLI:
```bash
pnpm wrangler login
```
*This will open a browser window for authorization. Log in using your Cloudflare account credentials.*

### Step B: Setup KV Namespace (If setting up fresh)
The application stores redirect records in Cloudflare KV. If you need to create a new KV namespace:
```bash
pnpm wrangler kv namespace create MY_SHORTENER_APP
```
Copy the ID generated in the output and replace the ID in `wrangler.jsonc`:
```jsonc
  "kv_namespaces": [
    {
      "binding": "MY_SHORTENER_APP",
      "id": "YOUR_NEW_KV_NAMESPACE_ID", // Replace here
      "remote": true
    }
  ]
```

### Step C: Generate Type Definitions
Sync your local development environment types with your Cloudflare bindings configuration:
```bash
pnpm run cf-typegen
```

### Step D: Build & Deploy to Production
Deploy the Worker to Cloudflare:
```bash
pnpm run deploy
```
Once completed, Wrangler will provide the deployment URL (configured in `wrangler.jsonc` as `intip.ajiahmad.my.id/*`).

---

### Troubleshooting

**`Authentication error [code: 10000]` on deploy**
Wrangler caches the Cloudflare account you picked once in
`node_modules/.cache/wrangler/wrangler-account.json`. If that account is not the
one your current login can reach, every API call fails. Delete the cache file and
deploy again:

```bash
rm -f node_modules/.cache/wrangler/wrangler-account.json
pnpm run deploy
```

The route in `wrangler.jsonc` uses `custom_domain: true`, so Cloudflare creates
the DNS record and the certificate for `intip.ajikkk.my.id` itself. A plain
`routes` entry (pattern + `zone_name`) does not create DNS, and the host stays
unreachable until you add the record by hand.

---

## 3. Testing endpoints

Use the Postman collection provided in the repository ([my-link-shortener.postman_collection.json](./my-link-shortener.postman_collection.json)) to test your local or deployed API routes.

See the [API Contract Documentation](./API_CONTRACT.md) for detailed descriptions of the request/response payloads.
