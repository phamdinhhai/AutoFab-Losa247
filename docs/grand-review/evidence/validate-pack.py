"""Validate documentation structure and immutable-source invariants; no app execution."""
import hashlib
import json
import pathlib
import re
import subprocess

E=pathlib.Path(__file__).resolve().parent
P=E.parent
R=P.parents[1]
SHA='56bac3870037a3e07788c02594c631090f5bd366'
required=['00_GRAND_REVIEW_EXECUTIVE_SUMMARY.md','01_PRODUCT_DEFINITION.md','02_REQUIREMENTS_TRACEABILITY.md','03_CAPABILITY_INVENTORY.md','04_BUSINESS_WORKFLOW_MAP.md','05_UI_UX_REVIEW.md','06_AI_AUTOMATION_REVIEW.md','07_EXTERNAL_INTEGRATIONS_REVIEW.md','08_ARCHITECTURE_DATA_SECURITY.md','09_CI_TEST_RELEASE_READINESS.md','10_GAP_OPPORTUNITY_REGISTER.md','11_DECISION_REGISTER.md','12_NEXT_ROADMAP_OPTIONS.md','GRAND_REVIEW_HANDOFF.md']
assert all((P/f).is_file() for f in required)
caps=json.loads((P/'capability-inventory.json').read_text(encoding='utf-8'))['capabilities']
ids={r['capabilityId'] for r in caps}
assert len(ids)==len(caps)==289
assert len([r for r in caps if r['recordKind']=='Provider module detail'])==193
missing=[]
for row in caps:
 assert row['reviewBaseline']==SHA
 assert row['capabilityName'] and not row['capabilityName'].startswith('UNKNOWN')
 assert row['verificationLevel']=='L2'
 for source in row['sourcePaths']:
  if not (R/source).exists():missing.append([row['capabilityId'],source])
 assert not (set(row['relatedCapabilities'])-ids),row['capabilityId']
assert not missing,missing
gaps=json.loads((P/'gap-opportunity-register.json').read_text())
assert len(gaps)==29 and len({g['gapId'] for g in gaps})==29
for gap in gaps: assert not(set(gap['relatedCapabilityIds'])-ids)
link_errors=[]
for file in P.rglob('*.md'):
 for target in re.findall(r'\]\(([^)]+)\)',file.read_text(encoding='utf-8-sig')):
  if '://' in target or target.startswith('#'):continue
  target=target.strip('<>').split('#')[0]
  if target and not (file.parent/target).exists():link_errors.append([str(file.relative_to(P)),target])
assert not link_errors,link_errors
head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=R,text=True).strip()
assert head==SHA
changed=subprocess.check_output(['git','diff','--name-only',SHA],cwd=R,text=True).splitlines()
assert not changed,changed
untracked=subprocess.check_output(['git','ls-files','--others','--exclude-standard'],cwd=R,text=True).splitlines()
assert all(f.startswith('docs/grand-review/') for f in untracked),untracked
for file in E.glob('*.json'):json.loads(file.read_text(encoding='utf-8-sig'))
result={'baseline':SHA,'result':'PASS','checks':{'requiredMarkdownArtifacts':len(required),'uniqueCapabilityRecords':len(caps),'providerModuleRecords':193,'gapRecords':len(gaps),'allCapabilitySourcePathsExist':True,'allCapabilityAndGapRelationsResolve':True,'allMarkdownFileLinksResolve':True,'allEvidenceJsonParses':True,'headUnchanged':True,'trackedSourceUnchanged':True,'onlyGrandReviewUntrackedFiles':True},'scope':'Documentation/schema/link/source-identity validation only; no app build, unit, browser, runtime or live operation executed','artifacts':[{'file':str(f.relative_to(P)),'sha256':hashlib.sha256(f.read_bytes()).hexdigest()} for f in sorted(P.rglob('*')) if f.is_file() and f.name!='validation-results.json']}
(E/'validation-results.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
print(json.dumps(result['checks'],indent=2))
