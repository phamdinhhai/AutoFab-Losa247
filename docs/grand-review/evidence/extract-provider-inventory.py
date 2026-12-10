"""Source-only Grand Review inventory. Does not import or execute application code."""
from pathlib import Path
import re
import json
from collections import Counter

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parent
baseline = '56bac3870037a3e07788c02594c631090f5bd366'
registration = (ROOT / 'apps/backend/src/providers.generated.ts').read_text(encoding='utf-8')
imports = dict(re.findall(r"import\s+(\w+)\s+from '@postmill-ai/provider-([^']+)'", registration))
registered_packages = {pkg for symbol,pkg in imports.items() if '...'+symbol in registration}
inventory = (ROOT / 'libraries/providers/PROVIDERS_INVENTORY.md').read_text(encoding='utf-8')
rows = re.findall(r'^\| ([^|]+) \| (ai|auth|comms|contentpack|email|media|payments|shortlink|social|storage|vpn) \| ([^|]+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|',inventory,re.M)
social_src=(ROOT/'libraries/providers/kernel/src/domains/social-capabilities.ts').read_text(encoding='utf-8')
social={}
for m in re.finditer(r"['\"]([^'\"]+)['\"]:\s*\{([^}]+)\}",social_src,re.S):
 social[m[1]]={k:json.loads(v) for k,v in re.findall(r'(\w+):\s*(true|false|\d+)',m[2])}
output=[]
for package,domain,provider,version,status,spec in rows:
 package,provider,version,status=map(str.strip,(package,provider,version,status))
 folder=ROOT/'libraries/providers'/package/'src'
 sources=[]
 for p in folder.rglob('*.ts'):
  if '.spec.' in p.name or '.int-spec.' in p.name: continue
  s=p.read_text(encoding='utf-8')
  if re.search(r"domain:\s*['\"]"+domain+r"['\"]",s) or (domain=='storage' and 'makeS3StorageModule({' in s): sources.append(p)
 source_text='\n'.join(p.read_text(encoding='utf-8') for p in sources)
 scopes=[]
 for scope in re.finditer(r'\bscopes\s*=\s*\[([^\]]*)\]',source_text,re.S): scopes+=re.findall(r"['\"]([^'\"]+)['\"]",scope[1])
 credentials=sorted(set(re.findall(r"\{\s*key:\s*['\"]([^'\"]+)['\"]",source_text)))
 flag={'ai':'DEV_DISABLE_AI','media':'DEV_DISABLE_MEDIA','shortlink':'DEV_DISABLE_SHORTLINKS','email':'DEV_DISABLE_EMAIL (empty exempt)','comms':'DEV_DISABLE_COMMS'}.get(domain,'always registered; domain-specific configuration still required')
 methods=sorted(set(re.findall(r'\b(?:async\s+)?([A-Za-z_]\w*)\s*\([^;{}]*?\)\s*(?::[^{};]+)?\s*\{',source_text)))
 output.append({'identity':domain+'/'+provider+'@'+version,'package':package,'domain':domain,'providerId':provider,'version':version,'lifecycle':status,'registered':package in registered_packages,'registrationSource':'apps/backend/src/providers.generated.ts','manifestSources':[p.relative_to(ROOT).as_posix() for p in sources],'declarationMechanism':'makeS3StorageModule' if 'makeS3StorageModule({' in source_text else 'manifest literal','declaredSocialCapabilities':social.get(provider) if domain=='social' else None,'oauthScopesLiteral':scopes,'credentialFieldNamesLiteral':credentials,'credentialCaveat':'Literal extraction only; inherited/dynamic credential fields and scopes require following adapter base/metadata. Empty array does not mean no credentials.','sourceMethodNames':methods,'featureFlag':flag,'origin':'Extended' if package=='facebook' else 'Native','baseline':baseline,'verificationLevel':'L2','currentStatus':'UNKNOWN','testEvidence':'Package contains spec: '+spec.strip()+'. Not execution evidence.','runtimeEvidence':'Not executed','liveEvidence':'Not executed','operationalEvidence':'Not accepted'})
assert len(output)==193
assert len(registered_packages)==165
assert all(x['registered'] and x['manifestSources'] for x in output)
(OUT/'provider-registry.json').write_text(json.dumps({'baseline':baseline,'method':'inventory table identities reconciled against actual registration imports/spreads and manifest literals or S3 factory calls; no runtime imports','counts':dict(Counter(x['domain'] for x in output)),'registeredPackages':len(registered_packages),'providers':output},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'rows':len(output),'packages':len(registered_packages),'counts':dict(Counter(x['domain'] for x in output))}))
