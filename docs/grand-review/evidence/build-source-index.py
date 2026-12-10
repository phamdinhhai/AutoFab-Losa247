"""Read-only census of the immutable review baseline; emits documentation evidence."""
import json
import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = pathlib.Path(__file__).resolve().parent
SHA = '56bac3870037a3e07788c02594c631090f5bd366'
paths = subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', SHA], cwd=ROOT, text=True).splitlines()

def read(path):
    return (ROOT / path).read_text(encoding='utf-8-sig', errors='replace')

packages = []
for path in paths:
    if path.endswith('/package.json') and (path.startswith('apps/') or path.startswith('libraries/')):
        obj = json.loads(read(path))
        packages.append({'path': path, 'name': obj.get('name'), 'version': obj.get('version'), 'scripts': obj.get('scripts', {}), 'dependencies': sorted(obj.get('dependencies', {}))})
controllers = []
for path in paths:
    if path.endswith('.controller.ts'):
        source = read(path)
        controllers.append({'path': path, 'classes': re.findall(r'export class (\w+)', source), 'controllerDecorators': re.findall(r'@(?:Controller|AuthenticatedController|PublicController)\(([^\n]*)', source), 'httpDecorators': re.findall(r'@(Get|Post|Put|Patch|Delete)\(([^\n]*)', source)})
schema = read('libraries/nestjs-libraries/src/database/prisma/schema.prisma')
result = {
    'baseline': SHA,
    'method': 'Paths enumerated with git ls-tree at SHA; unchanged working source read for declarations. Regex declarations are discovery evidence, not proof of executable route registration.',
    'trackedFileCount': len(paths),
    'applications': sorted({p.split('/')[1] for p in paths if p.startswith('apps/')}),
    'packages': packages,
    'frontendPages': [p for p in paths if p.startswith('apps/frontend/src/app/') and p.endswith('/page.tsx')],
    'controllers': controllers,
    'prismaModels': re.findall(r'^model (\w+)\s*\{', schema, re.M),
    'prismaEnums': re.findall(r'^enum (\w+)\s*\{', schema, re.M),
    'migrationFiles': [p for p in paths if '/migrations/' in p and p.endswith('/migration.sql')],
    'jobFiles': [p for p in paths if p.startswith('apps/backend/src/inngest/functions/')],
    'serviceFiles': [p for p in paths if p.endswith('.service.ts')],
    'repositoryFiles': [p for p in paths if p.endswith('.repository.ts')],
    'testFiles': [p for p in paths if re.search(r'\.(?:spec|test|eval|int-spec)\.tsx?$', p)],
    'workflowFiles': [p for p in paths if p.startswith('.github/workflows/')],
    'deploymentFiles': [p for p in paths if p.startswith('docker/') or p in ['Dockerfile', 'docker-compose.yaml', '.dockerignore']],
    'providerManifests': [p for p in paths if p.startswith('libraries/providers/') and p.endswith('manifest.ts')],
}
(OUT / 'source-index.json').write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(json.dumps({k: len(v) if isinstance(v, list) else v for k, v in result.items() if k not in ['method', 'baseline']}, indent=2))
