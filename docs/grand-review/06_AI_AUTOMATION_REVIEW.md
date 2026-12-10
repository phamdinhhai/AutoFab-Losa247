# AI, knowledge and automation — AS-IS

Baseline: `56bac3870037a3e07788c02594c631090f5bd366`; upstream comparison `21505377e1fdb4560b26856d86c9ab19465953c4`. This is source inspection (L2), not successful build, runtime, live-provider or operational acceptance. CI failures are reconciled in [09](09_CI_TEST_RELEASE_READINESS.md). Test files cited below were inspected, not executed by this reviewer.

## Existing AI foundation

`libraries/nestjs-libraries/src/ai/ai-model.provider.ts:AIModelProvider` is the shared gateway. `_resolveConfig` selects per-org category defaults and active encrypted provider configuration; no active org provider means AI is off. Utility, generator, agent and MCP are independent call scopes. `ProviderResolutionService` resolves versioned kernel modules. Thirty-one AI modules and thirty-seven media modules are registered; see [provider-registry.json](evidence/provider-registry.json) for all 193 modules across eleven domains. A module's `active` lifecycle and true-by-default `isProviderVerified` badge are not evidence of a live credential test.

The gateway already supplies model routing, configured fallback providers, provider-health tracking, circuit breaking, text/image/embedding models, AI SDK and LangChain adapters, token/spend recording, and prompt templates. `_prepareGeneration` loads org/brand/platform voice instructions and runs input guardrails; output is checked too. `generateObject` uses JSON mode then `_schema.parse(parsed)` when available. Its schema parameter is `any`, so generic `T` cannot be inferred from Zod at custom competitor call sites. Reported `unknown` access errors are consistent with the actual signature; adding assertions would conceal the contract problem.

`governance/budget.service.ts:BudgetService` checks org and provider daily/monthly caps and records spend, with `AI_PROVIDER_BUDGET_ENFORCE=false` able to disable enforcement. Deployment-wide settings are alert-only. Cached spend checks and after-call recording do not prove strict distributed cost reservation under concurrent calls; a runtime concurrency test is still needed. `semantic-cache.service.ts`, `telemetry.service.ts` and `model-router.service.ts` are reuse assets, not new Losa247 inventions.

`guardrail.service.ts` contains configurable regex-based prompt-injection, PII, moderation, brand-safety and NSFW checks. These are heuristic text checks; settings determine which entries run. They do not prove general prompt-injection immunity or visual safety. The custom competitor prompt includes untrusted reference text, but no action tools run within that direct structured generation. `AIModelProvider.generateObject` logs the first 200 characters of invalid structured output on parse failure: that can contain user/reference data. This is an inherited source-level logging risk requiring review against the no-PII-in-logs invariant, not a demonstrated leak in this review.

## Brand knowledge and retrieval

`brands/brands.service.ts`, `database/prisma/brands/brands.repository.ts` and `/brands` implement org-scoped profiles. `AIModelProvider._loadBrandVoice` loads explicit brand or default brand, language profiles and per-platform overrides. Brand voice is genuinely used by competitor analysis and generation through `brandId` and `platform` options.

`ai/governance/rag.service.ts:RagService` supports built-in pgvector, remote pgvector, Qdrant and Pinecone, chunking, embedding and org/brand scoping. `AIContentIndex` persists indexed content; `ai-user.controller.ts` exposes `/ai/brand-memory/index` and `/ai/brand-memory/search`. Brand-memory tools exist. Existence is not proof that a particular customer's documents are indexed or retrieval is enabled. External vector stores and embedding configuration are optional, not required for ordinary app startup.

The custom `CompetitorsService.analyzeItem` and `generateDraftFromItem` do **not** call RagService. Voice-grounded competitor generation exists; knowledge-retrieval-grounded competitor generation remains an integration gap. Native `chat/content-pipeline/agents/strategist.service.ts:_handler` explicitly calls `searchBrandMemory` and loads the default brand, swallowing retrieval failure into an empty context. This native path is the first reuse candidate before creating another intelligence engine.

## Agents and creative systems already present

`chat/load.tools.service.ts` builds a supervisor and Content, Media, Analytics and Ops specialists (`chat/agents/`). `chat/tools/tool.list.ts` registers 37 tools spanning integrations, publishing, image/video generation, Designer, analytics, campaigns, comments, generation, pipelines, RAG, brand memory, posts, files and stock. [agent-tools.json](evidence/agent-tools.json) lists the exact symbols and source paths. Tool availability does not imply the new Competitor Intelligence service is callable from agents: no competitor-specific tool is registered.

The separate native content pipeline has four in-process agents: strategist, copywriter, brand critic and finalizer (`chat/content-pipeline/pipeline-registry.data.ts`). The AI Designer mesh has six: conversationalist, art director, copywriter, asset, composer and vision critic (`ai-designer/agent-mesh/agent-registry.data.ts`). Namespaced pipeline IDs avoid shared process registry collisions. These systems serve different outputs (copy vs editable Designer documents); overlapping words do not justify removing either.

`chat/tools/tool.helpers.ts` requires organization and user context, enforces read/write access modes and denies writes for headless runs. MCP writes require `mcp:posts:write`; read requires `mcp:read`. `ToolFirewallService` bounds/filters tool inputs. `CommsConfirmationGate` parks outward actions for chat-app confirmation. These controls must be assessed together with tool-specific authorization and the approval defects in [08](08_ARCHITECTURE_DATA_SECURITY.md); their presence does not establish complete approval safety.

AI utility endpoints already include hashtags, comment replies, best time, repurpose, compliance, translate, variants, suggestions, prompt library and brand memory in `apps/backend/src/api/routes/ai-user.controller.ts`. Media generation is handled by `ai/governance/media.service.ts`, provider studios, `AIMediaJob` and polling jobs; custom competitor code imports a nonexistent `ai-media.service`, so optional generated media cannot currently be considered build-ready. The existing service should be reused after reconciling its contract.

## Custom research-to-draft implementation

`database/prisma/competitors/competitors.service.ts` performs source acquisition, canonical normalization, deduplication, item scoring and native `PostsService.createPost` draft creation. Structured analysis returns four scores (clamped 0–100), summary, takeaways, topics, angle, hook, format and reasoning. Generation requests originality, language, platform and tone; creates one native draft per selected active integration; records brand/campaign/reference IDs; and calls `setDraftPending` for each created post. A prompt instruction about originality is not a plagiarism detector.

The item-generation claim (`claimItemForGeneration`/`releaseGenerationClaim`) blocks ordinary duplicate generation. `forceRegenerate` intentionally bypasses it. A hard crash after claim and before release can leave recovery uncertain; no stale-claim recovery was demonstrated. `setDraftPending` failures are swallowed, so submission/approval state must be verified against actual policy guards. Multiple channels get separate draft groups and only the first post ID is stored on the reference item; traceability is therefore primary-post based.

Research → analysis → copy → native draft is implemented but currently FAIL for build readiness. Brand voice is connected. Campaign attribution is passed by manual generation; recurring rule generation has no campaign field passed. Performance feedback is available through native analytics tools but no automatic competitor-to-performance-learning loop was found. Human review is intended and represented, with release-blocking bypass concerns recorded separately.

## Recurring automation and operational guarantees

`apps/backend/src/inngest/functions/competitor-automation.ts` registers four actual functions through `functions/index.ts`:

| Function | Trigger | Concurrency | Service path |
|---|---|---|---|
| competitor-source-sync-sweep | UTC every 30 minutes | 1 | due authorized auto-sync sources → fan-out |
| competitor-sync-source | competitor/sync-source | 1 per source ID | syncSource |
| competitor-automation-sweep | UTC hourly | 1 | active content rules → fan-out |
| competitor-run-rule | competitor/run-rule | 1 per rule ID | runAutomationRule |

Events include org/source or org/rule IDs, time bucket and UUID, avoiding constant-ID recurrence black holes. Durable memoization wraps a complete service call, not each external side effect inside it. Inngest retry after a service failure may therefore repeat acquired data or AI work; dedup and generation claims partly mitigate this, but do not prove exactly-once AI spend. `USE_INNGEST` and a connected executor are required for recurrence; `DEV_DISABLE_CRON` does not disable Inngest crons.

`runAutomationRule` synchronizes selected active sources, scores bounded unscored candidates, filters by score/age, and generates drafts bounded by max-per-run and daily cap. It catches per-item/source failures, writes rule summaries and execution history, and notifies `/approvals`. This is a useful working implementation design, not a future proposal.

Important limitations: daily usage is summed from `CompetitorExecutionLog` only at completed runs; execution-log writes are swallowed. Manual Run Now calls the service directly, outside Inngest's per-rule lock. Concurrent manual runs or crash/retry between draft creation and history persistence can exceed the nominal cap. Source synchronization inside a content rule can also overlap independent source sync. Required regression tests: simultaneous manual/scheduled runs, failure after draft persistence, missing history write, revoked credentials during fetch, worker restart, stale claim recovery, and budget exhaustion.

Native automation value includes durable publishing and repeats, autopost recurrence, token refresh, analytics/comment collection, agent digests, notifications, media-job polling, retention, organization portability and comms synchronization (`apps/backend/src/inngest/functions/`). Reuse these before adding a parallel scheduler.

## Disposition and maturity

KEEP the kernel/gateway, native agents, RAG, Designer, media studios and Inngest. FIX build contracts, approval enforcement, collector authorization/isolation and automation cap/recovery guarantees first. INTEGRATE native knowledge/pipeline functionality into research only after CI and runtime convergence. No AI provider, collector, automated draft or publishing workflow receives L4–L6 from this review. Credential configuration, real usage quality, localized outputs, cost behavior and human acceptance remain explicitly unknown.
