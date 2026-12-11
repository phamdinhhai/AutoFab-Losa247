# Decisions

## Navigation preview

The explicit NEXT_PUBLIC_PRODUCT_PROFILE=MARKETING_CORE build setting enables the shell preview. Existing menu permissions and per-path hiding still apply. Sidebar and command navigation share the workspace selection, and shell post creation points to Studio. The setting is a UI preview until a runtime profile contract covers API, tools and workers. Leave it unset in production until those gates and the manual draft path have acceptance evidence.

## Draft identity

Native Post requires a non-null integration foreign key. Do not introduce a placeholder integration. Before a schema change, inventory dispatcher, analytics, public API, Group Distribution, and list/read consumers of Post.integration. Compare an additive 1:1 draft mapping with a nullable native identity and record the migration and rollback impact. The current editor serializes save and submit within one mounted instance. Multi-editor concurrency and retry-safe create require a persisted contract.

## Research and AI

Claims and receipts should use PostgreSQL and span all admission paths. Retain the competitor source authorization and revision fence and make the external pull follow claim. Existing schedule strings are interpreted as UTC. Preserve that interpretation when adding workspace timezone. Use org-scoped OpenRouter adapters; treat unknown external outcomes as a hold. Do not retry or fall back until outcome is known.
