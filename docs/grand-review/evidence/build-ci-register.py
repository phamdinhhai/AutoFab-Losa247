"""Expand root-cause families into exact candidate/run/job failure records."""
import json
import pathlib

P=pathlib.Path(__file__).resolve().parent
SHA='56bac3870037a3e07788c02594c631090f5bd366'
rows=[]
jobs=json.loads((P/'ci-job-matrix.json').read_text())
families={
'CI-01':(['UI-010','UI-006','UI-004'],'TS7006 implicit-any url fetcher parameters','Untyped custom SWR callback boundaries','bf596a28 custom competitor hook;56bac387 new approval/pulse fetchers','Typed fetchers and production build; HTTP error/success cases'),
'CI-02':(['UI-001'],'TS2322 WorkspaceNavGroup[] incompatibility','Menu/side-nav type contracts disagree','56bac387','Reconcile optional menu fields and verify role-filtered navigation'),
'CI-03':(['INT-005'],'TS2339 RSS entry.id','rss-parser Item lacks declared id','bf596a28','Validated RSS/Atom guid/id/link fixtures and backend build'),
'CI-04':(['AI-010','AI-012'],'TS2307 nonexistent media/ai-media.service','Existing AiMediaService is ai/governance/media.service.ts','bf596a28','Correct actual service API/DI and build/boot; optional-media test'),
'CI-05':(['AI-011','AI-012'],'TS2339 structured scoring/draft properties on unknown','generateObject schema any prevents inferred generic output','bf596a28','Schema-linked output typing and invalid-output/no-persistence cases'),
'CI-06':(['CONTENT-002','CONTENT-003'],'TS2304 / ReferenceError action is not defined','changePostStatus parameter is status; custom guard uses action','bf596a28','All schedule/draft/campaign/public status transitions under mandatory/optional policy'),
'CI-07':(['UI-001'],'react-hooks/set-state-in-effect at command-palette.tsx:45','Synchronous query/index reset in open effect','56bac387','Lifecycle fix without lint suppression; reopen/keyboard/focus cases'),
'CI-08':(['UI-001','UI-006','UI-008'],'i18n guard: ar243 missing/empty keys first failed locale','New English/Vietnamese keys not propagated to supported catalogs','Custom translation additions across bf596a28..56bac387','Every supported catalog nonempty and semantic review; retain guard'),
'CI-09':(['CONTENT-004'],'3 worker tests: getApprovalPolicy is not a function / expected poll rejection masked','Native worker mock contract stale after new approval guards','bf596a28 changed implementation; inherited fixtures','Realistic mocks plus mandatory approval, poll, fresh-state negative paths'),
'CI-10':(['CONTENT-003'],'4 approval/status assertions fail from undefined action','Same implementation defect as CI-06, not four distinct root causes','bf596a28','Approve/reject/promote; material edits and multichannel regressions'),
'CI-11':(['UI-001'],'Standalone SARIF ESLint command exits1; exact rule output unavailable','UNKNOWN in this job: diagnostics written to uncollected SARIF; Test/lint separately proves CI-07','UNKNOWN for exact SARIF findings; do not assume exhaustive parity','Recover SARIF/rerun exact declared lint before remediation signoff; no suppression'),
}
for job in jobs:
 if job['conclusion']!='failure':continue
 name=job['name'];run=job['run'];jid=job['job']
 if name in ['build','frontend-build','browser']:categories=['CI-01','CI-02']
 elif name=='backend-boot':categories=['CI-03','CI-04','CI-05','CI-06']
 elif name=='lint':categories=['CI-07']
 elif name=='test':categories=['CI-08','CI-09','CI-10']
 elif name=='Run eslint scanning':categories=['CI-11']
 else:raise ValueError(name)
 if run=='48097411849':evidence='ci-failures-'+run+'.log'
 elif run=='48097411929':evidence='ci-failures-'+run+'.log'
 elif run in ['48097411694','48097412106']:evidence='ci-failures-'+run+'.log'
 else:evidence='ci-job-log-'+str(jid)+'.log'
 for category in categories:
  caps,error,cause,origin,test=families[category]
  rows.append({'failureId':category+'-'+str(jid),'rootCauseFamily':category,'candidateSha':SHA,'workflowName': 'Test' if name in ['test','lint'] else 'Boot Guard' if name=='backend-boot' else 'ESLint' if name=='Run eslint scanning' else 'Build' if name=='build' else 'Designer Browser' if name=='frontend-build' else 'Designer video acceptance','runId':int(run),'jobId':jid,'jobName':name,'failingStep':job['failed_steps'],'errorEvidence':error,'evidenceFile':evidence,'jobUrl':'https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/'+run+'/job/'+str(jid),'affectedComponent':caps,'relatedCapabilityIds':caps,'rootCause':cause,'regressionOrigin':origin,'severity':'G0 release quality gate','classification':'Stale test fixture' if category=='CI-09' else 'Unresolved exact diagnostic output' if category=='CI-11' else 'Implementation regression','recommendedRemediation':'See ../09_CI_TEST_RELEASE_READINESS.md '+category+'; repair existing contracts without weakening lint/tests/security','requiredRegressionTest':test})
(P/'ci-failure-register.json').write_text(json.dumps(rows,indent=2)+'\n',encoding='utf-8')
print(len(rows),'exact-job/root-cause records')
