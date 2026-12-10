"""Normalize reviewer evidence into the single authoritative capability inventory."""
import csv
import json
import pathlib

EVIDENCE = pathlib.Path(__file__).resolve().parent
PACK = EVIDENCE.parent
SHA = '56bac3870037a3e07788c02594c631090f5bd366'
ALIASES = {
    'name': 'capabilityName',
    'currentSourcePaths': 'sourcePaths', 'frontendRoutesComponents': 'frontendRoutesAndComponents',
    'featureFlagsConfiguration': 'featureFlagsAndConfiguration', 'verificationTarget': 'reviewBaseline',
}

def camel(key):
    words = key.split('_')
    value = words[0] + ''.join(w.title() for w in words[1:])
    return ALIASES.get(value, value)

records = []
for name in ['capabilities-platform.json', 'capabilities-ui.json', 'capabilities-ai-integrations.json']:
    raw = json.loads((EVIDENCE / name).read_text(encoding='utf-8-sig'))
    if isinstance(raw, dict):
        raw = raw.get('capabilities', raw.get('records', []))
    for row in raw:
        row = {camel(k): v for k, v in row.items()}
        row['reviewBaseline'] = SHA
        row['recordKind'] = 'Frontend surface' if row['capabilityId'].startswith('UI-') else 'Business or platform capability'
        row['reviewerEvidenceFile'] = 'evidence/' + name
        if isinstance(row.get('currentBlockers'), str):
            row['currentBlockers'] = row['currentBlockers'].replace('; NONE', '')
        if row.get('knownLimitations') == 'NONE':
            row['knownLimitations'] = 'No additional limitation identified by sampled source inspection; runtime and live behavior unverified.'
        records.append(row)

providers = json.loads((EVIDENCE / 'provider-registry.json').read_text(encoding='utf-8-sig'))['providers']
for provider in providers:
    identity = provider['identity']
    paths = provider['manifestSources']
    changed = provider['providerId'] == 'facebook' or (provider['domain'] == 'social' and provider['providerId'].startswith('instagram'))
    records.append({
        'capabilityId': 'PROV-' + identity.replace('/', '-').replace('@', '-').upper(),
        'domain': 'External Integrations / ' + provider['domain'],
        'capabilityName': identity,
        'businessPurpose': 'Provide ' + provider['domain'] + ' functionality through the shared kernel; exact declared features in providerRegistryEvidence.',
        'origin': 'Extended' if changed else 'Native',
        'upstreamSourceReference': '21505377e1fdb4560b26856d86c9ab19465953c4:' + paths[0],
        'sourcePaths': paths,
        'relevantSymbols': 'Provider manifest/create/adapter; exact declarations in source and providerRegistryEvidence',
        'frontendRoutesAndComponents': 'Existing domain settings/studio/channel connector; see 05 and 07. Not every module has a distinct navigation entry.',
        'backendApiEndpoints': 'GET /providers/catalog?domain=' + provider['domain'] + '; domain API contracts in controller source index. Catalog existence does not expose all provider methods as HTTP routes.',
        'serviceImplementation': 'ProviderResolutionService → ProviderKernel → versioned module adapter',
        'databaseEntities': 'Domain-specific encrypted configuration/ledger; AIOrgProviderConfig, OrgProviderConfiguration, AuthProviderConfig or storage/domain settings as applicable; see 07.',
        'backgroundJobs': 'Domain-dependent; publishing/media/analytics/refresh jobs may use this provider. No provider-specific execution asserted.',
        'externalDependencies': 'Versioned workspace package ' + provider['package'] + '; remote vendor protocol if applicable.',
        'requiredCredentials': provider.get('credentialFieldNamesLiteral', []),
        'credentialCaveat': provider.get('credentialCaveat', 'Literal extraction incomplete; empty does not imply credential-free.'),
        'accessAuthorizationRequirements': 'Authenticated org/domain permission, configured provider and separately authorized external account/data. Platform auth/email/payment configuration follows domain ownership; not all configuration is tenant-owned.',
        'featureFlagsAndConfiguration': {'lifecycle': provider.get('lifecycle'), 'registered': provider.get('registered'), 'declaredSocialCapabilities': provider.get('declaredSocialCapabilities')},
        'relatedCapabilities': [],
        'implementationStatus': 'Registered source module',
        'verificationLevel': 'L2',
        'currentStatus': 'PARTIAL',
        'executedTestEvidence': 'Candidate hosted provider-suite aggregate passed with skipped files; individual live provider behavior not established. See 09. No local tests executed.',
        'runtimeEvidence': 'UNKNOWN: no current app runtime inspected',
        'liveEvidence': 'UNKNOWN: no current authorized vendor call inspected',
        'currentBlockers': 'Candidate build failures; external credentials, vendor access and mode acceptance UNKNOWN',
        'knownLimitations': 'Declared interface support is not vendor feature parity; literals may omit inherited fields. No L4/L5/L6 evidence.',
        'businessValue': 'Selective native reuse; Facebook-first priority does not require enabling every provider',
        'recommendedDisposition': 'KEEP',
        'reviewBaseline': SHA,
        'recordKind': 'Provider module detail',
        'providerRegistryEvidence': provider,
        'reviewerEvidenceFile': 'evidence/provider-registry.json',
    })

required = ['capabilityId', 'domain', 'capabilityName', 'businessPurpose', 'origin', 'upstreamSourceReference', 'sourcePaths', 'relevantSymbols', 'frontendRoutesAndComponents', 'backendApiEndpoints', 'serviceImplementation', 'databaseEntities', 'backgroundJobs', 'externalDependencies', 'requiredCredentials', 'accessAuthorizationRequirements', 'featureFlagsAndConfiguration', 'relatedCapabilities', 'implementationStatus', 'verificationLevel', 'currentStatus', 'executedTestEvidence', 'runtimeEvidence', 'liveEvidence', 'currentBlockers', 'knownLimitations', 'businessValue', 'recommendedDisposition', 'reviewBaseline']
ids = [r['capabilityId'] for r in records]
assert len(ids) == len(set(ids)), 'duplicate capability IDs'
for row in records:
    for field in required:
        if field not in row:
            row[field] = 'UNKNOWN: not established in reviewer source record'
    assert row['verificationLevel'] in ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6']

# Surfaces are linked to capabilities, rather than counted as separate engines.
terms = [('approval', 'CONTENT-003'), ('calendar', 'CONTENT-002'), ('campaign', 'CONTENT-006'), ('analytic', 'CONTENT-012'), ('notification', 'PLAT-006'), ('organization', 'PLAT-003'), ('workspace', 'PLAT-003'), ('file', 'OPS-001'), ('developer', 'PLAT-009'), ('sdk', 'OPS-007'), ('cli', 'OPS-008')]
for row in records:
    if row['capabilityId'].startswith('UI-'):
        related = set(row['relatedCapabilities'] if isinstance(row['relatedCapabilities'], list) else [])
        related.update(target for term, target in terms if term in row['capabilityName'].lower())
        row['relatedCapabilities'] = sorted(related)

records.sort(key=lambda r: r['capabilityId'])
output = {'schemaVersion': 1, 'baseline': SHA, 'scope': 'Source-level capability families, frontend facets, and each registered versioned provider. These facets overlap intentionally and are not an additive feature-completion denominator.', 'verificationPolicy': 'L2 is static inspection only. Individual candidate test outcomes are retained separately. No current runtime/live/operational acceptance asserted.', 'capabilities': records}
(PACK / 'capability-inventory.json').write_text(json.dumps(output, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
with (PACK / 'capability-inventory.csv').open('w', encoding='utf-8', newline='') as stream:
    writer = csv.DictWriter(stream, fieldnames=required)
    writer.writeheader()
    for row in records:
        writer.writerow({key: json.dumps(row[key], ensure_ascii=False) if isinstance(row[key], (list, dict)) else row[key] for key in required})
lines = ['# Authoritative capability inventory', '', 'Baseline `' + SHA + '`. The machine-readable [JSON](capability-inventory.json) and [CSV](capability-inventory.csv) carry every required record field. Reviewer shards are provenance; this consolidated inventory is the authority.', '', '## Interpretation', '', '- L0 absent; L1 implemented; L2 static verified; L3 build/unit verified; L4 runtime verified; L5 live verified where applicable; L6 operationally accepted.', '- Independent current status: PASS, FAIL, PARTIAL, BLOCKED, UNKNOWN, NOT APPLICABLE or DEFERRED. A failed build does not erase implementation. A registered provider does not establish live support.', '- Source families, UI facets and provider details intentionally overlap. Never divide passing rows by total rows to claim product completion.', '- All current records are conservatively capped at L2; test aggregates remain separately reported in [09](09_CI_TEST_RELEASE_READINESS.md). No current L4/L5/L6 is supported.', '', '## Capability families and surfaces', '', '| ID | Domain | Capability | Origin | Level / status | Disposition |', '|---|---|---|---|---|---|']
for row in records:
    if row['recordKind'] == 'Provider module detail':
        continue
    lines.append('| ' + ' | '.join(str(row.get(k, '')).replace('|', '/') for k in ['capabilityId', 'domain', 'capabilityName', 'origin']) + ' | ' + row['verificationLevel'] + ' / ' + row['currentStatus'] + ' | ' + row['recommendedDisposition'] + ' |')
lines += ['', '## Provider breadth', '', 'Each of the 193 registered domain/provider/version identities is a full record in the authoritative inventory; [provider-registry.json](evidence/provider-registry.json) preserves exact manifests, registration, literal credentials/scopes and declared social feature flags. Counts: AI31, auth10, comms5, contentpack4, email7, media37, payments4, shortlink20, social45, storage14, VPN16. Six free-stock browsers remain outside versioned stored configuration. Media-module count is not the UI studio count; one module may expose multiple studios.', '', '## Whole-repository coverage', '', '[source-index.json](evidence/source-index.json) enumerates five apps, 174 app/library package manifests, 132 frontend page files, 78 controllers, 104 Prisma models, 49 migration files, 153 services, 54 repositories, 1,324 test files, 44 job-directory files and 14 workflow files at the baseline. Counts are discoverability evidence, not a claim that every method or branch was exhaustively audited. Provider runtime factories are reconciled by the independent provider inventory, not filename matching.', '', 'Frontend detail: [surface manifest](evidence/frontend-surface-manifest.md). Backend/data/ops detail: [08](08_ARCHITECTURE_DATA_SECURITY.md) and [deployment](evidence/DEPLOYMENT_OPERATIONS.md). AI/agent tools and acquisition detail: [06](06_AI_AUTOMATION_REVIEW.md), [07](07_EXTERNAL_INTEGRATIONS_REVIEW.md), [agent-tools.json](evidence/agent-tools.json). Security-sensitive unresolved paths remain gates even when their capability family is implemented.']
(PACK / '03_CAPABILITY_INVENTORY.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
print(json.dumps({'records': len(records), 'familiesAndSurfaces': len(records)-len(providers), 'providerModules': len(providers)}))
