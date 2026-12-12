https://learn-mcp-step-08.shahzaibkaramat67.workers.dev/mcp

# Step 08 — Semantic Search with pgvector Notes

## 1. Implementation

The Step 08 Worker is deployed and implements semantic search using PostgreSQL, pgvector, Cloudflare Workers AI, and authenticated tenant context.

Implemented capabilities include:

- Semantic policy search using PostgreSQL and pgvector.
- Policy embeddings generated with Cloudflare Workers AI using `@cf/baai/bge-m3`.
- 1024-dimensional product and policy embedding support.
- Vector similarity search with a configurable similarity threshold.
- Policy passage retrieval with document and passage citations.
- Retrieval abstention when the best similarity score is below the configured threshold.
- Product description embedding and semantic product search implementation.
- Tenant-aware database access using authenticated organization context.
- Shared and enterprise database routing through Cloudflare Hyperdrive.
- PostgreSQL Row-Level Security (RLS) for policy documents and passages.
- Atomic policy document replacement and product embedding update migrations.

The live MCP endpoint is:

`https://learn-mcp-step-08.shahzaibkaramat67.workers.dev/mcp`

## 2. Database and AI Setup

- Dedicated Step 08 D1 authentication database: `learn-mcp-step-08-auth`.
- Shared and enterprise Neon database branches configured.
- Shared and enterprise Hyperdrive bindings configured.
- Dedicated KV namespace: `learn-mcp-step-08-notes`.
- PostgreSQL pgvector extension version recorded as 0.8.7.
- Migration history includes migrations through `0017_atomic_policy_and_product_embeddings.sql`.
- Migration `0016` introduced policy tables, product descriptions, vector columns, vector indexes, and policy document support.
- Migration `0017` added atomic policy replacement and product embedding updates.
- Policy document and passage tables use enabled and forced Row-Level Security.
- Tenant database operations establish organization context before protected queries.
- Cloudflare Workers AI embedding model: `@cf/baai/bge-m3`.

Migration records and code inspection establish implementation details, but do not independently prove every aspect of deployed runtime isolation.

## 3. Automated and Local Testing

- `npm run typecheck` passed.
- `npm test` passed: **119 tests** — 109 Vitest tests and 10 Cloudflare Worker/index tests.
- Deterministic retrieval evaluation passed: 10/10 expected documents appeared in the top three results.
- Deterministic abstention evaluation passed: 2/2 expected abstentions.
- Real-model retrieval evaluation passed: 10/10 expected documents appeared in the top three results.
- Real-model abstention evaluation passed: 2/2 expected abstentions at the configured 0.65 threshold.
- Product, policy, embedding, and Worker test suites passed.

The real-model evaluation used the configured test dataset and embedding setup. These results do not establish successful positive product retrieval through the deployed MCP connector.

Database-backed integration tests that write or delete records were not run as part of this final verification.

## 4. Live Deployment and MCP Verification

- **Worker:** Deployed successfully.
- **Live MCP endpoint:** The URL at the beginning of this document.
- **OAuth metadata:** Relevant discovery endpoints returned HTTP 200.
- **Unauthenticated MCP access:** Returned the expected HTTP 401 response.
- **ChatGPT:** Connected successfully and displayed all 15 Step 08 MCP tools.
- **Claude:** Connected successfully and displayed all 15 Step 08 MCP tools.

### 4.1 ChatGPT Live Policy Retrieval

ChatGPT successfully retrieved the product returns and refunds policy.

Verified response details:

- Eligible products may be returned within 45 calendar days after delivery.
- Products must be eligible for return.
- Products must be unused and include their original packaging.
- Refunds are issued to the original payment method after inspection.
- Retrieved policy passages had similarity scores above the configured 0.65 threshold.

ChatGPT also correctly abstained on an unrelated Mars space-tourism question. The best similarity score was 0.3723, below the 0.65 threshold.

### 4.2 Claude Live Policy Retrieval

Claude successfully retrieved the same product returns and refunds policy.

- Retrieved the relevant policy document and passage.
- Returned the 45-calendar-day return period and eligibility conditions.
- Retrieved policy similarity was above the configured 0.65 threshold.

Claude also correctly abstained on an unrelated Mars space-tourism question. The best similarity score was 0.3937, below the 0.65 threshold.

### 4.3 Screenshot Evidence

The following live connector screenshots are present in `screenshots/`:

- `chatgpt.png` — ChatGPT positive policy retrieval.
- `chatgpt-abstention.png` — ChatGPT abstention.
- `claude.png` — Claude positive policy retrieval.
- `claude-abstention.png` — Claude abstention.

## 5. Verification Boundaries

The following items have not been independently verified and must not be treated as completed production evidence:

- **Positive product retrieval:** The live product search did not return a verified positive product result.
- **Runtime tenant isolation:** Cross-tenant policy search isolation has not been independently verified through a live runtime test.
- **Database integration tests:** Write/delete integration tests were not run.
- **Enterprise live routing:** Successful enterprise routing through the deployed Claude and ChatGPT connectors has not been independently established by the tests recorded here.

The migration and application code provide RLS and tenant-context implementation evidence. They do not replace a runtime cross-tenant isolation test.

## 6. Remaining Work

- Complete an approved, non-destructive runtime tenant-isolation verification.
- Verify positive product retrieval using appropriate searchable product descriptions.
- Review the final staged changes and ensure only intended Step 08 files are included.
- Confirm no secrets or local credentials are included in staged files.
- Ensure the four screenshots meet the bootcamp submission requirements.
- Add the Project defence video link when available.
- Complete the final Git review before creating the `step-08-done` tag and pushing.
- Complete the bootcamp submission form after the final review.

Database-writing tests, migrations, and seed operations require explicit approval before execution.

## Three-Line Reflection

I learned how vector embeddings, pgvector similarity search, and retrieval thresholds can be combined to build semantic search with citations and abstention.
The hardest part was verifying authentication, deployment, and reliable retrieval across ChatGPT and Claude; I worked through it using automated tests, live connector checks, and careful debugging.
Next, I want to strengthen my understanding of runtime tenant isolation and improve semantic product retrieval with better evaluation data.
