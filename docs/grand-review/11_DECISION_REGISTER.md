# Decision register

Baseline `56bac3870037a3e07788c02594c631090f5bd366`. Owner source means the current Grand Review directive; no missing historical conversation is reconstructed as fact. A commit proves implementation, not acceptance.

| ID | Decision / source | Classification | Rationale, affected components, dependencies and consequences | Remaining questions |
|---|---|---|---|---|
| DEC-01 | Postmill primary foundation; O§3 | OWNER APPROVED | Reuse monorepo/providers/native product; no foundation reopening absent material blocker | None |
| DEC-02 | Internal business product, rapid delivery/usability; O§3 | OWNER APPROVED | Prioritize actual daily operations over generic SaaS expansion; preserve native billing infrastructure unless justified | Pilot roles and acceptance workflow |
| DEC-03 | Facebook-first, incremental releases; O§3,15 | OWNER APPROVED | Retain multi-channel native value while prioritize Page research/content workflow | Which authorized accounts/sources pilot? |
| DEC-04 | Official/unofficial reuse and auxiliary languages allowed; O§3 | OWNER APPROVED | Python collector permitted; unofficial alone not a rejection criterion; licenses and access authorization still required | Operational acceptance of each method |
| DEC-05 | Distinct workflow UI may be substantially customized; O§3 | OWNER APPROVED | Existing shell retained as baseline; no authorization for another redesign during review | Usability priorities after evidence |
| DEC-06 | Preserve working behavior/user data; O§3–4 | OWNER APPROVED | No destructive cleanup/schema changes; pre-fix baseline preserved | Migration validation before release |
| DEC-07 | Review-first, no feature wave; O§4,26 | OWNER APPROVED | Source/CI investigation and documentation only; remediation separate | None |
| DEC-08 | Docker pause constraint; O§16 | OWNER APPROVED | No restart/pulls/services in this workstream; runtime evidence UNKNOWN | Explicit runtime authorization/state handled by leader |
| DEC-09 | ProviderKernel sole resolution; AGENTS.md | SETTLED TECHNICAL DECISION | Do not reintroduce registries or AI env fallback; per-org/versioned credentials and capabilities | Verify each call site |
| DEC-10 | Controller/service/repository layering, org scopes, encryption/CSRF/RBAC; AGENTS.md | SETTLED TECHNICAL DECISION | Retain production invariants and separate billing gate | Fix defects without weakening gates |
| DEC-11 | Inngest, not former workflow orchestrator; AGENTS.md | SETTLED TECHNICAL DECISION | Existing job infrastructure and event identity reused | Candidate recovery/idempotency evidence |
| DEC-12 | Legacy global provider configs/role/subsystems removed; AGENTS.md | SUPERSEDED | Removed designs are historical, not supported alternative paths | Update stale docs if found |
| DEC-13 | Custom competitor/approval/collector/frontend waves; four custom commits | UNCONFIRMED ASSUMPTION for product acceptance | Implementation exists but full owner acceptance cannot be inferred from author or message | Obtain acceptance criteria in brainstorming |
| DEC-14 | Community distribution is currently manual queue; GroupDistributionService | SETTLED TECHNICAL DECISION (AS-IS description) | No external group publishing call in service; manual status/URL recorded | Is manual enough for Alpha? |
| DEC-15 | Repair candidate CI then prove smallest workflow; reviewer | AGENT RECOMMENDATION | Highest-value reuse path; no product redesign required | Owner may select roadmap alternative |
| DEC-16 | Deep-link existing configuration; fix Studio save/submit/context; reviewer | AGENT RECOMMENDATION | Source-confirmed continuity defects, reuse native screens | Exact editing identity UX after acceptance discussion |
| DEC-17 | Languages beyond vi/en and release translation contract | OPEN | Existing multilingual catalogs versus custom vi/en controls need explicit supported scope | Which languages are release-critical? |
| DEC-18 | Pilot cost/draft caps, approval SLA, source authorization owner | OPEN | Required operational policy for automation/live collection | Who authorizes sources and owns revocation? |
| DEC-19 | New agents/collectors/performance feedback expansion | OPEN | Opportunity only; absent E2E evidence does not approve implementation | Business value after Alpha workflow proof |

Documentation drift: `agents/frontend.md` states Tailwind 3 while repository entry AGENTS states Tailwind 4; `apps/frontend/package.json` pins `tailwindcss: 4.3.3` and `@tailwindcss/postcss: ^4.3.3`, confirming the Tailwind 3 agent doc is stale. Native Postmill brand/SaaS descriptions coexist with new Losa identity; these are inherited documentation, not reversal of DEC-02. Extension popup still labels Postmill. Custom frontend claims such as submitted/healthy/brand-grounded require underlying evidence and are not acceptance records.
