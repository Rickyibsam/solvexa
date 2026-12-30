# Solvexa

**Discover. Connect. Automate.**

Solvexa is an independent, free-first API discovery, testing and automation workspace. It is not coupled to any other business software project.

## Product modules
- API Directory — searchable catalogue with category, authentication and pricing metadata.
- Testing Lab — safe endpoint checks and response inspection.
- AI Research — evidence-based API and tool research with official documentation.
- Automation Builder — reusable workflows connecting approved services.
- Health Monitoring — scheduled availability and latency checks.
- Toolbox — practical utilities and developer helpers.

## Current milestone: foundation (v0.1.0)
- Responsive dashboard shell.
- Express + TypeScript server.
- Health endpoint and catalogue/statistics API.
- Small starter catalogue with client-side search and filters.
- Render Blueprint starter configuration.

The starter catalogue is illustrative. Pricing and authentication metadata must be verified against official provider documentation before being treated as current facts.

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

## Security principles
- Never commit secrets or credentials.
- Treat external API descriptions and responses as untrusted input.
- Endpoint testing must include SSRF protections, private-network blocking, DNS/IP validation, strict timeouts and response-size limits.
- Never execute arbitrary code or user-supplied scripts on the server.
- Keep integrations disabled until credentials, scopes and permissions are explicitly configured.

## Status
This is the initial foundation. Database persistence, authentication, endpoint testing, AI research, workflows and monitoring are not implemented yet.
