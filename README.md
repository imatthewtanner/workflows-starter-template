# Cloudflare Workflows Starter Template

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/cloudflare/templates/tree/main/workflows-starter-template)

<!-- dash-content-start -->

A real-time, interactive demonstration of [Cloudflare Workflows](https://developers.cloudflare.com/workflows) with live updates via WebSockets and Durable Objects. This template showcases durable multi-step workflows with time-based delays, event-driven pauses, and real-time status visualization.

<!-- dash-content-end -->

![Cloudflare Workflows Starter Template](assets/template-screenshot.png)

## Getting Started

### Installation

```bash
npm install
```

### Development

Configure a local API token without committing it:

```bash
printf 'API_TOKEN=%s\n' "$(openssl rand -hex 32)" > .dev.vars
```

```bash
npm run dev
```

Visit `http://localhost:5173` to see the interactive demo.
The UI prompts for the token on the first unauthorized API call and stores it in
browser local storage. Remove the `workflow-api-token` local-storage entry when
it is no longer needed. WebSocket authentication uses a bearer token encoded in
the `Sec-WebSocket-Protocol` header; tokens are never placed in URLs.

### Deployment

Set a strong bearer token as a Worker secret before deployment:

```bash
openssl rand -hex 32 | npx wrangler secret put API_TOKEN
```

Without `API_TOKEN`, all workflow API and WebSocket requests fail closed with
`503 Service Unavailable`. For a deliberately public, rate-limited
demonstration only, set `ALLOW_DEMO_ACCESS=true`. Never commit either setting.
Cloudflare rate-limiting rules are recommended for Internet-facing deployments.

```bash
npm run deploy
```

## API controls

HTTP clients must send `Authorization: Bearer <API_TOKEN>`. Workflow IDs are
restricted to 128 URL-safe characters. Workflow-start requests reject all
bodies. Approval events require `application/json`, are limited to 4 KiB, and
accept only a boolean `approved` field plus an optional comment of at most 2,000
characters. Request secrets are not logged.

## Learn More

- [Cloudflare Workflows Documentation](https://developers.cloudflare.com/workflows)
- [Durable Objects Documentation](https://developers.cloudflare.com/durable-objects)
- [Workers Documentation](https://developers.cloudflare.com/workers)
