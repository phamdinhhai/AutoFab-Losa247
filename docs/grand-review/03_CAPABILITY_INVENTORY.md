# Authoritative capability inventory

Baseline `56bac3870037a3e07788c02594c631090f5bd366`. The machine-readable [JSON](capability-inventory.json) and [CSV](capability-inventory.csv) carry every required record field. Reviewer shards are provenance; this consolidated inventory is the authority.

## Interpretation

- L0 absent; L1 implemented; L2 static verified; L3 build/unit verified; L4 runtime verified; L5 live verified where applicable; L6 operationally accepted.
- Independent current status: PASS, FAIL, PARTIAL, BLOCKED, UNKNOWN, NOT APPLICABLE or DEFERRED. A failed build does not erase implementation. A registered provider does not establish live support.
- Source families, UI facets and provider details intentionally overlap. Never divide passing rows by total rows to claim product completion.
- All current records are conservatively capped at L2; test aggregates remain separately reported in [09](09_CI_TEST_RELEASE_READINESS.md). No current L4/L5/L6 is supported.

## Capability families and surfaces

| ID | Domain | Capability | Origin | Level / status | Disposition |
|---|---|---|---|---|---|
| AI-001 | AI | Governed multi-provider model gateway | Native | L2 / PARTIAL | FIX |
| AI-002 | AI | AI budget and usage controls | Native | L2 / PARTIAL | KEEP |
| AI-003 | AI | Guardrails and tool firewall | Native | L2 / PARTIAL | IMPROVE |
| AI-004 | Brand and Strategy | Brand voice and platform/language profiles | Native | L2 / PARTIAL | KEEP |
| AI-005 | Brand and Strategy | Brand Knowledge and RAG | Native | L2 / PARTIAL | INTEGRATE |
| AI-006 | AI | Prompt templates and library | Native | L2 / PARTIAL | KEEP |
| AI-007 | AI | Supervisor and specialist agents | Native | L2 / PARTIAL | EXPOSE |
| AI-008 | AI | Multi-agent content pipeline | Native | L2 / PARTIAL | INTEGRATE |
| AI-009 | AI and Creative | AI Designer agent mesh | Native | L2 / PARTIAL | KEEP |
| AI-010 | AI and Creative | AI media studios and job polling | Native | L2 / PARTIAL | FIX |
| AI-011 | Market Intelligence | Competitor AI analysis and scoring | Custom | L2 / FAIL | FIX |
| AI-012 | Content Operations | Research-to-native-draft generation | Custom | L2 / FAIL | FIX |
| AI-013 | AI | AI marketing utilities | Native | L2 / PARTIAL | EXPOSE |
| AUTO-001 | Automation | Recurring acquisition | Custom | L2 / PARTIAL | IMPROVE |
| AUTO-002 | Automation | Recurring research-to-draft production | Custom | L2 / FAIL | FIX |
| AUTO-003 | Automation | Native durable publishing and repeats | Native | L2 / FAIL | FIX |
| AUTO-004 | Automation | Native recurring support operations | Native | L2 / PARTIAL | KEEP |
| CONTENT-001 | Content Operations | Composer, post drafts and threads | Extended | L2 / FAIL | FIX |
| CONTENT-002 | Content Operations | Calendar scheduling and date changes | Extended | L2 / FAIL | FIX |
| CONTENT-003 | Content Operations | Mandatory approval and rejection | Extended | L2 / FAIL | FIX |
| CONTENT-004 | Content Operations | Publishing, worker claim and recovery | Extended | L2 / FAIL | FIX |
| CONTENT-005 | Content Operations | Publication retry and repeating posts | Extended | L2 / PARTIAL | KEEP |
| CONTENT-006 | Content Operations | Campaign hub and cross-entity organization | Extended | L2 / FAIL | IMPROVE |
| CONTENT-007 | Performance and Engagement | Campaign reports and public sharing | Native | L2 / PARTIAL | KEEP |
| CONTENT-008 | Content Operations | Manual community distribution queue | Custom | L2 / FAIL | INTEGRATE |
| CONTENT-009 | Content Operations | Content sets, signatures and tags | Native | L2 / PARTIAL | KEEP |
| CONTENT-010 | Automation and Operations | Native autopost feed rules | Native | L2 / PARTIAL | CONSOLIDATE |
| CONTENT-011 | Performance and Engagement | Comment inbox, replies, assignment and handling | Native | L2 / PARTIAL | KEEP |
| CONTENT-012 | Performance and Engagement | Persisted analytics, insights and exports | Native | L2 / PARTIAL | KEEP |
| CONTENT-013 | Market Intelligence | Native public-account metric watchlist | Native | L2 / PARTIAL | INTEGRATE |
| INT-001 | Market Intelligence | MANUAL_IMPORT | Custom | L2 / PARTIAL | KEEP |
| INT-002 | Market Intelligence | BROWSER_CLIP | Custom | L2 / PARTIAL | KEEP |
| INT-003 | Market Intelligence | FACEBOOK_GRAPH_API | Custom | L2 / PARTIAL | KEEP |
| INT-004 | Market Intelligence | META_AD_LIBRARY | Custom | L2 / PARTIAL | KEEP |
| INT-005 | Market Intelligence | RSS_FEED | Custom | L2 / FAIL | FIX |
| INT-006 | Market Intelligence | WEBSITE_URL | Custom | L2 / PARTIAL | KEEP |
| INT-007 | Market Intelligence | FACEBOOK_GQL_BRIDGE | Custom | L2 / PARTIAL | KEEP |
| INT-008 | Market Intelligence | FACEBOOK_GQL_COLLECTOR | External | L2 / PARTIAL | FIX |
| INT-009 | Market Intelligence | Normalization, deduplication and metrics refresh | Custom | L2 / PARTIAL | KEEP |
| INT-010 | External Integrations | Facebook managed Page OAuth, publishing and engagement | Extended | L2 / PARTIAL | KEEP |
| INT-011 | External Integrations | social provider family | Native | L2 / PARTIAL | KEEP |
| INT-012 | External Integrations | ai provider family | Native | L2 / PARTIAL | KEEP |
| INT-013 | External Integrations | media provider family | Native | L2 / PARTIAL | KEEP |
| INT-014 | External Integrations | storage provider family | Native | L2 / PARTIAL | KEEP |
| INT-015 | External Integrations | shortlink provider family | Native | L2 / PARTIAL | KEEP |
| INT-016 | External Integrations | vpn provider family | Native | L2 / PARTIAL | KEEP |
| INT-017 | External Integrations | contentpack provider family | Native | L2 / PARTIAL | KEEP |
| INT-018 | External Integrations | comms provider family | Native | L2 / PARTIAL | KEEP |
| INT-019 | External Integrations | email provider family | Native | L2 / PARTIAL | KEEP |
| INT-020 | External Integrations | auth provider family | Native | L2 / PARTIAL | KEEP |
| INT-021 | External Integrations | payments provider family | Native | L2 / PARTIAL | KEEP |
| OPS-001 | Automation and Operations | File library, folders, uploads and thumbnails | Native | L2 / PARTIAL | KEEP |
| OPS-002 | Automation and Operations | Storage routing, quotas, usage and audit | Native | L2 / PARTIAL | KEEP |
| OPS-003 | Automation and Operations | Organization export/import portability | Native | L2 / PARTIAL | KEEP |
| OPS-004 | Automation and Operations | Retention, user export and deletion | Native | L2 / PARTIAL | KEEP |
| OPS-005 | External Integrations | Outbound webhooks | Native | L2 / PARTIAL | KEEP |
| OPS-006 | Automation and Operations | Health, request tracing and run ledger | Native | L2 / PARTIAL | KEEP |
| OPS-007 | External Integrations | Published TypeScript SDK | Native | L2 / PARTIAL | IMPROVE |
| OPS-008 | Automation and Operations | Operator CLI and migrations/backfills | Native | L2 / PARTIAL | KEEP |
| OPS-009 | Automation and Operations | Production image and internal deployment assets | Extended | L2 / FAIL | FIX |
| OPS-010 | Automation and Operations | Backup/restore documented procedure | Native | L2 / PARTIAL | IMPROVE |
| PLAT-001 | Core Platform | Identity login, registration and SSO | Native | L2 / PARTIAL | KEEP |
| PLAT-002 | Core Platform | Session rotation, logout and profile | Native | L2 / PARTIAL | KEEP |
| PLAT-003 | Core Platform | Organizations, team and workspace setup | Extended | L2 / PARTIAL | KEEP |
| PLAT-004 | Core Platform | Organization roles and permission catalog | Native | L2 / PARTIAL | KEEP |
| PLAT-005 | Core Platform | API keys and scoped clipper keys | Extended | L2 / FAIL | FIX |
| PLAT-006 | Core Platform | Notifications, preferences, push and digests | Native | L2 / PARTIAL | KEEP |
| PLAT-007 | Core Platform | Audit and administrative controls | Native | L2 / PARTIAL | KEEP |
| PLAT-008 | Core Platform | Billing entitlements and subscriptions | Native | L2 / PARTIAL | KEEP |
| PLAT-009 | External Integrations | Public REST API and OAuth consent | Native | L2 / FAIL | IMPROVE |
| PLAT-010 | External Integrations | Instance federation | Native | L2 / PARTIAL | DEFER |
| UI-001 | Core platform | Workspace navigation and command palette | Extended | L2 / PARTIAL | IMPROVE |
| UI-002 | Core platform | Authentication and setup | Native | L2 / PARTIAL | IMPROVE |
| UI-003 | Core platform | Workspace selection and role-aware shell | Native | L2 / UNKNOWN | KEEP |
| UI-004 | Core platform | Operational dashboard pulse | Extended | L2 / PARTIAL | FIX |
| UI-005 | Brand and strategy | Brand voice visual kit and knowledge workspace | Native | L2 / UNKNOWN | ENABLE |
| UI-006 | Market intelligence | Research inbox sources scoring and saved research | Custom | L2 / PARTIAL | FIX |
| UI-007 | Market intelligence | Browser clipper and structured import | Extended | L2 / UNKNOWN | ENABLE |
| UI-008 | AI and creative | Research-informed AI Content Studio | Custom | L2 / PARTIAL | FIX |
| UI-009 | AI and creative | Native creative studios and AI Designer | Native | L2 / UNKNOWN | ENABLE |
| UI-010 | Content operations | Approval Center and human review | Extended | L2 / PARTIAL | FIX |
| UI-011 | AI and creative | File library and shared media picker | Native | L2 / UNKNOWN | KEEP |
| UI-012 | Content operations | Native Composer calendar bulk and retry | Extended | L2 / PARTIAL | FIX |
| UI-013 | Brand and strategy | Campaign planning and reporting workspace | Native | L2 / PARTIAL | INTEGRATE |
| UI-014 | Content operations | Manual community distribution queue | Custom | L2 / UNKNOWN | EXPOSE |
| UI-015 | Performance and engagement | Comments inbox and replies | Native | L2 / UNKNOWN | ENABLE |
| UI-016 | External integrations | Facebook publishing through native provider pipeline | Extended | L2 / PARTIAL | FIX |
| UI-017 | Performance and engagement | Native analytics and share reports | Native | L2 / UNKNOWN | ENABLE |
| UI-018 | Automation and operations | Source and content Automation Center | Custom | L2 / PARTIAL | IMPROVE |
| UI-019 | External integrations | Integration Center and revocation affordances | Custom | L2 / PARTIAL | IMPROVE |
| UI-020 | Core platform | Localization and product identity | Extended | L2 / PARTIAL | FIX |
| UI-021 | Core platform | Notifications preferences and profile | Native | L2 / UNKNOWN | KEEP |
| UI-022 | External integrations | SDK and public REST surface | Native | L2 / UNKNOWN | KEEP |
| UI-023 | External integrations | CLI and MCP integration surfaces | Native | L2 / UNKNOWN | KEEP |
| UI-024 | AI and creative | Native AI Agent conversations and tools UI | Native | L2 / UNKNOWN | ENABLE |
| UI-025 | Core platform | Native settings administration surfaces | Native | L2 / UNKNOWN | KEEP |

## Provider breadth

Each of the 193 registered domain/provider/version identities is a full record in the authoritative inventory; [provider-registry.json](evidence/provider-registry.json) preserves exact manifests, registration, literal credentials/scopes and declared social feature flags. Counts: AI31, auth10, comms5, contentpack4, email7, media37, payments4, shortlink20, social45, storage14, VPN16. Six free-stock browsers remain outside versioned stored configuration. Media-module count is not the UI studio count; one module may expose multiple studios.

## Whole-repository coverage

[source-index.json](evidence/source-index.json) enumerates five apps, 174 app/library package manifests, 132 frontend page files, 78 controllers, 104 Prisma models, 49 migration files, 153 services, 54 repositories, 1,324 test files, 44 job-directory files and 14 workflow files at the baseline. Counts are discoverability evidence, not a claim that every method or branch was exhaustively audited. Provider runtime factories are reconciled by the independent provider inventory, not filename matching.

Frontend detail: [surface manifest](evidence/frontend-surface-manifest.md). Backend/data/ops detail: [08](08_ARCHITECTURE_DATA_SECURITY.md) and [deployment](evidence/DEPLOYMENT_OPERATIONS.md). AI/agent tools and acquisition detail: [06](06_AI_AUTOMATION_REVIEW.md), [07](07_EXTERNAL_INTEGRATIONS_REVIEW.md), [agent-tools.json](evidence/agent-tools.json). Security-sensitive unresolved paths remain gates even when their capability family is implemented.
