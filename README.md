# DocChat AI

A multimodal document assistant for general conversation and questions about PDFs. Built with Next.js and the Google Gemini Developer API, with streamed answers and request-scoped document handling.

**Status:** local build, browser, live Gemini, and live Redis verification have passed. The current Vercel deployment has a reproducible PDF validation failure; a diagnostic correction awaits an owner-approved release and production verification.

## Features

- General chat and follow-up questions with a bounded conversation window.
- Streaming Markdown with tables, lists, headings, code blocks, and copy controls.
- PDF selection and drag-and-drop, document metadata, removal, and conversation reset.
- Native PDF understanding with document-grounded instructions and page references when identifiable.
- Stop, retry, regenerate, loading, error, and quota states.
- Responsive desktop/mobile layout, keyboard controls, and light/dark themes.
- Server-side validation and distributed request and estimated-input budgets.

This is **native multimodal document understanding, not RAG**. There is no retrieval pipeline, vector database, permanent document storage, or separate backend.

## Technology

| Layer | Implementation |
| --- | --- |
| Application | Next.js 16.5 App Router, React 19, TypeScript |
| Presentation | Tailwind CSS 4/PostCSS, custom CSS, Lucide icons |
| Markdown | React Markdown and remark-gfm |
| AI | Google Gen AI SDK; configured model: gemini-3.1-flash-lite |
| PDF validation | pdf-lib in a disposable Node worker |
| Distributed limits | Upstash Redis HTTPS REST API and atomic Lua |
| Deployment target | Vercel Hobby, Node.js 24 |

## Architecture

```mermaid
flowchart LR
  Browser[React session: messages + PDF] -->|multipart request| API[Next.js route handler]
  API --> Requests[Atomic request quotas]
  Requests --> Validate[Bounded history + PDF validation]
  Validate --> Budget[Atomic estimated-input budget]
  Budget -->|text + inline PDF| Gemini[Gemini Developer API]
  Gemini -->|visible response text| API
  API -->|NDJSON stream| Browser
  Requests <-->|hashed identifiers + counters| Redis[Upstash Redis]
  Budget <-->|input-cost estimates| Redis
```

The browser keeps the active PDF in memory and resends it with each question. The server validates the file, converts it to inline Gemini data, and retains no user document between requests. Adding/removing a PDF or starting a new conversation clears context. Refreshing clears browser state.

Provider access, environment configuration, PDF parsing, and rate limiting stay in server-only modules. Cache Components is disabled. Development and builds use Next.js's Webpack/PostCSS path; system fonts avoid build-time font downloads.

## Run locally

Prerequisites: Node.js 24 LTS, npm, and a Gemini Developer API key. Production chat also requires an Upstash Redis database.

```powershell
npm ci
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Set the values below in .env.local, then start the app:

```powershell
npm run dev
```

Open [localhost:3000](http://localhost:3000).

| Variable | Purpose |
| --- | --- |
| GEMINI_API_KEY | Server-side Gemini Developer API credential |
| GEMINI_MODEL | Explicit model; initial value is gemini-3.1-flash-lite |
| UPSTASH_REDIS_REST_URL | Production HTTPS REST endpoint ending in .upstash.io |
| UPSTASH_REDIS_REST_TOKEN | Production read/write REST token |
| RATE_LIMIT_IP_SALT | Stable random secret, at least 32 characters, for network-identifier hashing |
| LIMIT_* | Optional lower ceilings, listed in .env.example |

Never use NEXT_PUBLIC_ for confidential values. The example contains placeholders only; .env.local must stay untracked. Existing process environment variables take priority over .env.local, so check for stale terminal overrides after rotating credentials. Keep the Google project and Redis database on their free plans. The application does not enable billing, use Vertex AI, or switch models automatically.

### Available commands

| Command | Purpose |
| --- | --- |
| npm run dev | Development server |
| npm run lint | ESLint |
| npm run typecheck | Next.js type generation and TypeScript |
| npm run build | Production build |
| npm start | Serve the production build |

## API

| Endpoint | Behavior |
| --- | --- |
| GET /api/health | Configuration status, public model identifier, effective limits; no inference |
| POST /api/health | Rate-limited real inference probe in development; 404 in production |
| POST /api/chat | Same-origin multipart upload, validation, admission checks, streamed answer |

Chat fields are messages, a JSON array of alternating user/assistant role/content objects starting and ending with a user, and document, an optional single PDF File.

Successful responses use application/x-ndjson with document, delta, and done events. A done event is required for successful completion. HTTP failures before streaming return a sanitized error object; mid-stream failures emit a safe error event. Quota responses include Retry-After. Raw provider errors, hidden reasoning, and credentials are not forwarded.

## Limits and security

| Resource | Application ceiling |
| --- | --- |
| PDF | One file, 2 MiB, 20 pages |
| User message | 2000 characters |
| Retained history | 10 messages, 32000 characters total |
| Assistant output | 2048 tokens, 12000 visible characters |
| Total multipart body | 3 MiB, measured from actual bytes |
| Requests per network/IP | 3 per rolling minute, 20 per UTC day |
| Global requests | 10 per rolling minute, 100 per UTC day |
| Estimated aggregate input | 200000 units per rolling minute |
| Generation deadline | 55 seconds; route maxDuration 60 seconds |

The alternating context window normally sends at most 9 messages; older messages remain visible until reset but are not sent to Gemini. Every follow-up includes its retained history and attached PDF again.

Production admission uses two atomic Redis gates. The first checks all four request allowances before reserving them. Minute limits use exact rolling 60-second logs, preventing fixed-minute boundary bursts; daily counters reset at UTC midnight. The second gate reserves estimated input units after PDF validation. A budget rejection retains the request charge and starts no inference. Failed/aborted inference does not refund admitted reservations. Expiring keys and Redis's clock keep instances consistent.

The input estimate is **not an exact token count or proven upper bound**. It uses UTF-8 bytes of retained text/system instructions, 32 units per message, 512 overhead, and 4096 units per PDF page. No extra provider token-counting calls are made. Actual Gemini usage can differ, so upstream 429 remains possible. During local verification, the configured project's owner confirmed Free Tier allowances of 15 RPM, 250000 input TPM, and 500 RPD; other clients in the same project share those provider allowances.

Only Vercel's platform-controlled x-vercel-forwarded-for header is trusted in production. Missing configuration, unavailable identity, malformed Redis responses, or Redis outages fail closed with HTTP 503; there is no production memory fallback. Local development mirrors the policy in memory. Other production hosts need a trusted-header adapter.

## PDF processing and privacy

- PDF checks cover MIME type, extension, signature, byte size, EOF marker, parser validity, encryption, supported structure, and page count. Encrypted, corrupt, XFA, and over-limit files are rejected.
- Parsing runs in a disposable worker with a 5-second deadline and V8 heap limits. Parser diagnostics are discarded. pdf-lib and its runtime dependencies are explicitly included in Next.js production file tracing.
- Known document errors return HTTP 400 PDF_UNREADABLE. Worker initialization, dependency, protocol, and unexpected parser failures return sanitized HTTP 500 PDF_VALIDATION_UNAVAILABLE; timeouts and worker memory exhaustion return HTTP 503. Validation remains fail closed.
- Failure-only server logs contain fixed processing stages, initialization/resolution status, allowlisted error names/codes, worker exit/timeout details, elapsed time, Node/platform, and deployment commit. They never include exception messages/stacks, file paths/names, PDF bytes/text, conversations, credentials, or IP addresses. A random diagnostic identifier joins the failure and worker-exit records; a requested termination can produce exit code 1.
- The assistant treats PDF contents as untrusted reference data. It is instructed to distinguish document facts from general knowledge, acknowledge missing information, and avoid invented citations. These instructions cannot guarantee factual accuracy or defeat every prompt injection; verify answers and page references.
- Documents and chat contents are not saved to a database or logged by the application. Redis stores only hashed network identifiers, counts, timestamps, reservation IDs, and input estimates.
- Markdown raw HTML is disabled and external Markdown images are omitted. Responses use no-store; security headers prevent framing and MIME sniffing and restrict browser device permissions.
- Stopping cancels the local stream; already-started Google processing may still use quota. Resetting releases application references, not secure memory erasure or deletion from Google's systems.
- Google may retain/use Free Tier content to improve its products. Use public or sample documents and never upload confidential or sensitive information. Review the [Gemini API terms](https://ai.google.dev/gemini-api/terms) and [pricing disclosure](https://ai.google.dev/gemini-api/docs/pricing).

## Verification results

The following results were observed locally on 6 December 2026. Maintainer test infrastructure and diagnostics are kept outside this public source release; this table describes observed verification, not test commands available from a fresh clone.

| Check | Observed result |
| --- | --- |
| Backend validation/handler tests | 29 passed; includes real PDF workers, document/internal failure classification, deadlines, dependency failures, streaming, quotas, estimates, and sanitized upstream 429 handling |
| Browser regression tests | 6 Chrome scenarios passed on desktop/mobile; inference mocked |
| Live Gemini acceptance | Five real requests across two runs verified chat memory, PDF facts/pages/missing information, follow-ups, streaming, and stop; reset/isolation also passed |
| Live Redis verification | Actual Lua tested with isolated counters: all limits, concurrency, boundary retention, daily last slots, expiry, and cleanup; outage behavior simulated |
| Static checks and build | ESLint, TypeScript, and production build passed |
| Production safeguards | Local built server verified fail-closed chat and disabled inference probe; compiled PDF worker/input/stream tested with mocked upstreams |
| Credential checks | Configured secrets absent from client assets; local environment file ignored |
| Clean publication snapshot | 41 eligible files copied outside the workspace; locked install, build, lint, types, production startup, and PDF worker execution passed without private files or real credentials |

The current production alias was verified against release commit dbfba0b. A synthetic nine-page PDF passes locally but returns HTTP 400 PDF_UNREADABLE on that deployment. Its underlying worker failure remains unconfirmed because that release discards worker errors. The diagnostic correction has not been deployed. Mocked tests do not establish provider availability; local live tests do not prove deployed operation.

## Deployment

1. Review the repository contents and publish to your Git host when ready.
2. Import it into Vercel Hobby as a Next.js project using Node.js 24 and npm run build.
3. Set the server-side environment variables above in the intended Vercel environments. Use a free-tier Redis database and the Gemini Developer API Free Tier. Do not enable paid plans or automatic upgrades.
4. Keep the same IP salt across instances. Use a dedicated Redis database for this application. Redeploy after changing configuration.
5. Test the deployed URL: configuration status, streamed chat/follow-ups, PDF questions and references, removal/reset, session isolation, mobile layout, quota errors, fail-closed protection, and production POST health returning 404.

Configuration status does not perform a Google or Redis connectivity test. After releasing the diagnostic correction, reproduce one PDF request and inspect pdf_validation_failure and the matching pdf_validation_worker_exit in Vercel Runtime Logs. Confirm the logged deploymentCommit matches the released commit before interpreting the result. Inspect the deployed function dependencies if dependency resolution/loading fails; do not infer document corruption from an internal failure.

## Limitations and roadmap

No authentication, persistent history, retrieval, antivirus, separate OCR pipeline, multiple documents, or large uploads. Uncommon PDFs may need re-exporting. Context is bounded, page references can be wrong, token budgets are estimates, and users sharing a network share the same allowance.

Next steps are an owner-approved diagnostic release, confirmation of the production PDF failure cause, and public-URL verification. Future improvements may include token-aware history selection, accessibility auditing, and privacy-preserving operational metrics. Retrieval would be a separately scoped feature.
