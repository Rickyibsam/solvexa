# Solvexa

**Discover. Connect. Automate.**

Solvexa is an independent, free-first API discovery, testing and automation workspace. It is not coupled to any other business software project.

## Product modules
- API Directory — searchable catalogue with category, authentication and pricing metadata.
- Testing Lab — safe endpoint checks and response inspection.
- AI Research — evidence-based API and tool research with official documentation.
- Automation Builder — reusable workflows connecting approved services.
- Health Monitoring — persisted provider targets and manual availability/latency checks; scheduled checks and outbound alerts remain a worker/integration milestone.
- Automation Builder — persisted workflows with safe, curated API-test steps and execution history.
- AI Research — persisted research jobs backed by an explicitly configured AI Gateway-compatible endpoint.
- Toolbox — practical utilities and developer helpers.

## Open-source project hub (first delivery)

A category-based discovery page is available at `/open-source.html` and linked from the dashboard. It includes:
- Build Your Own X — Learn & Build
- Awesome — Developer Resources
- Public APIs — API Directory
- freeCodeCamp — Coding Education
- n8n — Workflow Automation
- Ollama — AI Models
- Kubernetes — Cloud & DevOps
- React Native — Mobile Development

The hub supports live text search, category filters, and sorting by the approximate popularity figures supplied in the project brief. Each project links to its upstream GitHub repository and official documentation. This is a discovery/catalogue integration, not a claim that upstream engines have been installed, forked, or embedded. Any deeper integration requires a separate license, security, dependency, compute-cost and attribution review. No paid service is enabled.

## Current milestone: platform core (v0.2.0)
- Responsive dashboard shell.
- Express + TypeScript server.
- Health endpoint and catalogue/statistics API.
- Small starter catalogue with client-side search and filters.
- Render Blueprint starter configuration.
- Neon infrastructure declaration in `neon.ts`.
- Neon PostgreSQL tables for workspaces, members, API test history, workflows/runs, monitoring targets/checks and research jobs.
- Authenticated workspace API routes under `/api/platform`.
- Workspace Services UI at `/platform.html`.
- Neon Function health endpoint at `neon/functions/health/index.mjs`.

The starter catalogue is illustrative. Pricing and authentication metadata must be verified against official provider documentation before being treated as current facts.

## Neon setup

The linked Neon project is `Solvexa`, branch `production`, in `aws-us-east-2`.

Declared services:
- PostgreSQL (included with every Neon project).
- Managed Better Auth.
- AI Gateway.
- Private Object Storage bucket: `uploads`.
- Neon Function: `health`.
- Realtime (preview feature).

Link the existing project locally (do not create another project):

```bash
npm install
neon login
neon link --org-id org-hidden-frost-58164263 --project-id silent-resonance-64777691 --branch production -y
neon deploy
```

The `.neon` link file and all local environment files are git-ignored. Never commit `.env`, `.env.local`, database URLs, auth secrets, gateway tokens, or storage credentials.

Neon CLI note: PostgreSQL is automatic, not a `--services` option; Realtime is declared as `preview: { realtime: true }` in `neon.ts`. The CLI `--services` list is for the other supported service toggles. The project already has Auth, AI Gateway, Object Storage and Realtime enabled; the health Function has been deployed.

## Local development

```bash
npm install
npm run dev
```

Build and run:

```bash
npm run build
npm start
```

Health check: `GET /health`

Catalogue: `GET /api/catalogue?q=weather&auth=none`

## Planned architecture
- Web application and API hosted on Render.
- PostgreSQL on Neon for catalogue records, test history, monitoring checks and workflow definitions.
- Background worker for scheduled health checks and longer-running research tasks.
- Provider credentials stored encrypted and isolated by workspace.
- No paid API, subscription, credit purchase or paid infrastructure without explicit owner approval.

## Platform API

Authenticated routes require a Neon Auth session and a configured `DATABASE_URL`:
- `GET /api/platform/me` — current user and workspace.
- `GET|POST /api/platform/workflows` — list/create workflows.
- `POST /api/platform/workflows/:id/run` — execute a workflow made only of curated API-test steps.
- `GET /api/platform/workflow-runs` — execution history.
- `GET|POST /api/platform/monitor-targets` — list/create approved provider monitors.
- `POST /api/platform/monitor-targets/:id/check` — run a manual check.
- `GET|POST /api/platform/research` — list/run AI research when the AI Gateway endpoint and key are configured.

The additive schema is recorded in `neon/migrations/001_platform_core.sql` and has been applied to the existing production Neon branch. Render's `DATABASE_URL` uses a restricted `solvexa_app` read-write role scoped to the public schema.

## Security principles
- Never commit secrets or credentials.
- Treat external API descriptions and responses as untrusted input.
- Endpoint testing must include SSRF protections, private-network blocking, DNS/IP validation, strict timeouts and response-size limits.
- Never execute arbitrary code or user-supplied scripts on the server.
- Keep integrations disabled until credentials, scopes and permissions are explicitly configured.

## Status
Neon infrastructure is provisioned and the database connection has been verified with a read-only test query. The health Function deployment is active. The Express app's Object Storage and Realtime application flows still need implementation. AI Research requires owner-configured `NEON_AI_GATEWAY_URL` and `NEON_AI_GATEWAY_API_KEY`; it remains disabled until configured. Monitoring targets and manual checks are implemented, but scheduled checks and outbound alerts need a scheduled worker/notification integration. Mobile app source generation is available in Developer Studio; native build/signing still requires a compatible build runner. The Function's public HTTP invocation and local `npm run build` have not yet been verified from this workspace.
