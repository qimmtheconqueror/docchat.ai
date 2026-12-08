# DocChat.AI

DocChat.AI is a lightweight AI-powered document and conversational assistant. Start a general conversation, attach a PDF when you need more context, and explore its contents through summaries, questions, and streamed follow-up answers. It uses Gemini's native multimodal understanding without a vector database or retrieval pipeline.

## Live Demo

[Try DocChat.AI](https://docchat-ai-rouge.vercel.app)

The demo is deployed on Vercel. The model migration in this checkout has not yet been deployed or verified in production; the live interface and configured model may differ. Availability and response times depend on shared usage limits and provider availability.

Use public or sample documents. **Do not upload sensitive, personal, or confidential information.**

## Key Features

- General AI conversation and multi-turn follow-up questions.
- Native PDF question answering, summarization, and document exploration.
- Real-time streamed responses with Markdown, tables, code blocks, and copy controls.
- First-PDF attachment during an existing conversation, preserving earlier messages.
- One retained document per conversation, with removable and replaceable unused attachments.
- One reusable composer: expanded on the homepage and compact during conversation.
- Responsive light-themed interface, keyboard controls, Stop, retry, and regeneration.
- Session-based conversation state, server-side PDF validation, and distributed rate limiting.

## Technology Stack

| Area | Technologies |
| --- | --- |
| Application | Next.js 16.5 App Router, React 19, TypeScript |
| Interface | Tailwind CSS 4/PostCSS, shared CSS tokens, Lucide icons |
| Responses | React Markdown, remark-gfm, NDJSON streaming |
| AI | Google Gemini Developer API, Google Gen AI SDK, `gemini-3.5-flash-lite` default model |
| PDF validation | pdf-lib in Node.js Worker Threads |
| Quotas | Upstash Redis REST API and atomic Redis Lua scripts |
| Runtime and hosting | Node.js 24, Vercel |
| Build and development | esbuild for worker bundling, Next.js Webpack build, ESLint, TypeScript, Playwright |

pdf-lib validates the document; Gemini interprets its contents. esbuild and Playwright are build/development tooling rather than external application services.

## Gemini Model

The default is `gemini-3.5-flash-lite`, with an explicit server-side `GEMINI_MODEL` override. The existing Google Gen AI SDK 3.7.0 supports streamed text, native inline PDFs, and bounded multi-turn history without changing API architecture. Google documents a 1,048,576-token input window and 65,536-token output limit; the application retains its smaller limits below. See the [official model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite).

The documented knowledge cutoff is **March 2026**, with some domains limited to **January 2025**. Answers can still be inaccurate, slow, or unavailable. See the [Google DeepMind model card](https://deepmind.google/models/model-cards/gemini-3-5-flash-lite/).

The application keeps `maxOutputTokens: 2048`, one candidate, and `includeThoughts: false`. Thinking remains at the model's default minimal level; hiding thought summaries does not disable thinking. Only visible answer text is forwarded; thought parts, signatures, and other provider metadata are excluded. See [Google's thinking documentation](https://ai.google.dev/gemini-api/docs/thinking).

Standard input/output is available on [Free Tier](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite). The owner confirmed this project's active limits on 8 December 2026: 15 RPM, 250,000 input TPM, and 500 RPD. Application ceilings remain 10 global requests per rolling minute, 100 per UTC day, and 200,000 estimated input units per rolling minute, with stricter per-network limits. Estimates cannot strictly enforce Google's token quota. Provider quotas are project-wide, reset on Google's schedule, and do not guarantee capacity; check [active rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) before changing models or deploying to another project.

HTTP retries and SDK automatic continuation are disabled, preserving one upstream inference attempt per quota reservation. There is no model fallback. Quota exhaustion returns a sanitized 429; provider HTTP 408/504 and local deadlines are classified as timeouts, while unavailable service remains a separate error. Failures after streaming starts use a sanitized NDJSON error and preserve partial text. Failure-only server warnings contain a generated request ID, model identifier, upstream status when available, category, elapsed time, timeout source, and stream state. They exclude raw exceptions and user content. A successful smoke test does not guarantee future provider availability.

## System Architecture

```mermaid
flowchart TD
    Browser[Browser / React session] -->|Messages and optional PDF: multipart| Route[Next.js API route]
    Route --> Origin[Same-origin check]
    Origin --> Requests[Atomic request quota reservation]
    Requests <--> Redis[(Upstash Redis)]
    Requests --> Input[Bounded body, fields and conversation validation]
    Input --> HasPDF{PDF attached?}
    HasPDF -->|Yes| Worker[Isolated PDF validation worker]
    HasPDF -->|No| Budget[Estimated input-budget reservation]
    Worker --> Budget
    Budget <--> Redis
    Budget --> SDK[Google Gen AI SDK]
    SDK --> Gemini[Gemini: text and native PDF understanding]
    Gemini --> Stream[Visible response text / NDJSON stream]
    Stream --> Browser
```

The browser sends recent role/content messages and the optional PDF with each request. The server reserves request quota before parsing, validates the input, reserves estimated input units, and starts inference. General chat skips the PDF worker. A PDF is encoded on the server and included once in the first retained user turn; it is resent on subsequent document questions. The server retains no document between requests.

## Engineering Highlights

- **Native document understanding:** PDFs go directly to Gemini as multimodal input. There are no embeddings, semantic retrieval, vector database, or RAG pipeline.
- **Bounded context:** recent messages are selected within message and character ceilings. Earlier messages can remain visible without being sent to the model.
- **Streaming and cancellation:** NDJSON delivers visible text progressively, with Stop, retry, regeneration, and sanitized stream errors. Cancellation cannot guarantee that already-started provider work or quota use is reversed.
- **Atomic distributed quotas:** Redis Lua reserves per-network/global request allowances and an estimated input budget with concurrency-safe updates and expiration. Minute limits use sliding 60-second windows; daily limits reset at UTC midnight. Admitted attempts remain charged after validation failures, errors, or cancellation.
- **Estimated budgeting:** retained history, system instructions, and validated PDF pages contribute to a weighted estimate. No extra provider token-counting request is made; these units are not exact Gemini token counts.
- **Isolated PDF validation:** disposable workers enforce document, time, and memory limits. A self-contained worker bundle avoids runtime parser-package resolution in serverless functions; the production build verifies its deployment trace.
- **Fail-closed protection:** production chat is unavailable when distributed protection is missing or unhealthy. The SDK makes one inference attempt per reservation, with no silent model switch.
- **Reusable interface and isolation:** one composer adapts to conversation state. Messages and documents remain in each tab's session memory; the conversation thread owns primary scrolling while the composer occupies its actual layout height.

## Application Limits

These are the default application ceilings, verified against the source and `.env.example`. Optional server settings can lower them. They are **not Gemini provider quotas**; Google independently enforces project/model allowances, which may also be consumed by other applications.

| Resource | Default limit |
| --- | --- |
| PDFs per conversation | 1 |
| PDF size | 2 MiB |
| PDF length | 20 pages |
| User message length | 2,000 characters |
| Submitted conversation history | 10 messages maximum |
| Submitted history text | 32,000 characters |
| Generated output | 2,048 tokens maximum |
| Requests per network | 3 per sliding minute; 20 per UTC day |
| Requests across the application | 10 per sliding minute; 100 per UTC day |
| Shared estimated input budget | 200,000 units per sliding minute |
| Incoming multipart payload | 3 MiB |

History must alternate between user and assistant and end with a user question. With the default 10-message ceiling, the standard client therefore submits at most nine alternating messages. Assistant text is additionally capped at 12,000 characters. Users behind the same public network address share its allowance. Starting a new conversation, attaching/removing a draft PDF, or refreshing does not reset distributed quotas.

## Known Limitations

- A conversation supports one retained PDF, within the byte/page limits above. Unused draft attachments can be replaced or removed without clearing general history. Once a PDF contributes an answer, including a partial answer, exploring another PDF requires an explicit New conversation.
- There are no accounts or permanent conversation/document storage in the application. Refreshing clears local session state.
- Older messages may remain visible while falling outside the bounded context submitted to Gemini. Native PDF input is resent for document requests.
- Input budgeting is estimated; actual provider token usage can differ.
- AI answers and page references can be inaccurate. Interpretation quality depends on the document's structure and contents; verify important claims against the original.
- Encrypted, corrupt, and unsupported PDFs are rejected. Some documents may need to be exported again.
- There is no vector database, embeddings, semantic search, or RAG pipeline.
- Free-tier quotas, shared network/global limits, and provider outages can temporarily prevent requests. The public demo has no guaranteed availability or response time.

## Security and Privacy

Credentials stay in server-only modules and environment variables. The API checks request origin, bounds actual incoming bytes, validates conversation roles, and checks PDF type/signature, structure, encryption, and page count. Worker time/memory isolation protects parsing resources. Safe Markdown rendering, visible-text-only streaming, and sanitized errors reduce unintended content exposure.

Production uses distributed request and estimated-input reservations and fails closed when protection is unavailable. Redis holds temporary counters, cost estimates, and hashed network identifiers; documents and conversations are not stored there. App-side document handling is request-scoped, and each browser tab owns its conversation/document state.

**PDFs and conversation inputs are sent to Google Gemini.** Temporary application state does not determine Google's data handling. Free Tier terms permit content use for product improvement and human review; provider retention and monitoring follow the [Gemini API terms](https://ai.google.dev/gemini-api/terms) and [abuse-monitoring documentation](https://ai.google.dev/gemini-api/docs/usage-policies). Do not submit sensitive, confidential, or personal information.

## Getting Started

Prerequisites: Node.js 24, npm, Git, and a Gemini Developer API key. Public production chat also needs an Upstash Redis database and the protection settings below.

```powershell
git clone https://github.com/qimmtheconqueror/docchat.ai.git
cd docchat.ai
npm ci
Copy-Item .env.example .env.local
```

Fill in `.env.local`, then start development:

```powershell
npm run dev
```

Open [localhost:3000](http://localhost:3000). After changing credentials, restart the server so its configuration and SDK client reload.

To build and run locally in production mode:

```powershell
npm run build
npm start
```

Development and production builds automatically generate the self-contained PDF worker. The production build also checks its function trace. Keep this pipeline intact; generated worker artifacts should not be committed manually.

## Environment Variables

Copy the sanitized `.env.example`; never commit `.env.local` or use a `NEXT_PUBLIC_` prefix for server credentials.

| Variable | Requirement |
| --- | --- |
| `GEMINI_API_KEY` | Required for inference; Gemini Developer API key |
| `GEMINI_MODEL` | Optional; defaults to `gemini-3.5-flash-lite`; update existing Vercel overrides explicitly |
| `UPSTASH_REDIS_REST_URL` | Required for production chat; HTTPS REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | Required for production chat; REST token |
| `RATE_LIMIT_IP_SALT` | Required for production chat; random value of at least 32 characters, stable across instances |
| `LIMIT_*` | Optional lower ceilings listed in `.env.example`; values above the application ceilings are rejected |

Development uses process-local in-memory request and budget limits, even if Redis credentials are present. Production always requires complete Redis configuration and has no in-memory fallback: missing or unhealthy protection blocks chat. Configuration health reports configuration readiness rather than proving live Google/Redis connectivity.

## Deployment

1. Import the GitHub repository into Vercel as a Next.js project.
2. Use Node.js 24 and the existing `npm run build` command.
3. Add the required server environment variables to the intended Vercel environments. Keep the IP salt consistent across instances.
   For this migration, set `GEMINI_MODEL=gemini-3.5-flash-lite`; an existing `gemini-3.1-flash-lite` override takes precedence over the new default. Keep the current API key, protection settings, and application limits.
4. Preserve automatic worker generation and `/api/chat` output tracing.
5. Verify the deployed commit and test general chat, first-PDF attachment with preserved history, document follow-ups, Stop/retry, draft replacement, retained-document New conversation, quota errors, privacy controls, and mobile scrolling.

The project is designed for Gemini Developer API Free Tier, a free-tier Upstash database, and Vercel Hobby. Paid services are not required by this implementation; free allowances and hosting terms can change. Do not enable billing or paid upgrades as part of setup. Redeploy after changing production configuration.

## Verification

| Area | Evidence |
| --- | --- |
| Backend logic | 36 tests passed; validation, worker failures, streaming, quotas, budgets, SDK compatibility, sanitized diagnostics, and one-attempt safeguards |
| Browser E2E | 37 Chrome scenarios passed across desktop/tablet, six mobile portrait sizes, landscape, keyboard-height, and enlarged-text simulations; health/chat services are mocked, not live Gemini/Redis |
| PDF runtime | Real isolated worker execution, including malformed/encrypted rejection and a nine-page incident-scale fixture; compiled SDK/history boundary uses mocked upstreams |
| Build and safeguards | Local production build, type/lint checks, worker trace, fail-closed HTTP checks, and secret scan passed |
| Public clone contents | An earlier clean 43-file publication snapshot passed installation/build/tracing, lint/types, and compiled PDF execution without credentials or private infrastructure; this snapshot test was not repeated for the model migration |
| Live Gemini 3.5 | Five paced local-handler calls passed on 8 December 2026: general chat, conversation recall, native two-page PDF summary, document follow-up, and streaming cancellation. Each made one upstream call with HTTP 200; four completed with STOP. This used the real SDK/worker and the development limiter, not deployed production |
| Earlier Redis integration | Live Redis Lua concurrency, limits, and expiration checks passed previously; Redis was unchanged and live connectivity was not repeated for this migration |
| Deployed PDF handling | Owner previously confirmed successful PDF inference after the bundled-worker release |
| Remaining acceptance | Owner-approved publication, explicit Vercel model override, deployed commit/model and smoke verification; physical mobile keyboards and non-Chrome browsers |

Mocked service tests establish application behavior, not current provider availability. Local production checks do not establish that this checkout is deployed.

## Author

Created by **Aqim Kurnia**

GitHub: [qimmtheconqueror](https://github.com/qimmtheconqueror)
