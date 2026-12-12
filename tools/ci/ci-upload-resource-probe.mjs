
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const base = 'http://localhost:4007';
const revision = process.env.APP_REVISION;
const app = process.env.D7_APP_CONTAINER;
const root = process.env.RUNNER_TEMP;
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.match(revision ?? '', /^[a-f0-9]{40}$/);
assert.match(app ?? '', /^[a-f0-9]{64}$/);
assert.ok(root && path.isAbsolute(root));
const evidence = path.join(root, 'losa-browser-evidence', 'upload-resource-probe.json');
const sampleScript = [
  'cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.peak',
  'awk \'/^oom_kill / { print $2 }\' /sys/fs/cgroup/memory.events',
  'df -B1 /tmp | awk \'NR==2 { print $4 }\'',
  'du -sb /uploads | cut -f1',
  'find /tmp -ignore_readdir_race -maxdepth 2 -path "/tmp/postmill-upload-*/*" -type f -printf "%s\\n" | awk \'{sum += $1; count++} END {printf "%.0f\\n%d\\n", sum, count}\'',
  'for d in /tmp/postmill-vframe-* /tmp/nginx/client_body; do',
  '  [ -d "$d" ] || continue',
  '  find "$d" -ignore_readdir_race -type f -printf "%s\\n"',
  'done | awk \'{sum += $1; count++} END {printf "%.0f\\n%d\\n", sum, count}\'',
].join('\n');

const report = { revision, storage: 'drive-off', samples: [], files: [], result: 'FAIL',
  scope: 'Hosted measurement of two padded originals and graceful cleanup; does not establish live Drive, crash recovery, or Bizfly capacity.' };

async function sample(phase) {
  const { stdout } = await exec('docker', ['exec', app, 'sh', '-ec', sampleScript], { timeout: 5000 });
  const fields = stdout.trim().split(/\s+/);
  assert.equal(fields.length, 9, 'The runner must expose cgroup v2 and app disk metrics');
  assert.ok(fields.every((value) => /^\d+$/.test(value)));
  const [memoryCurrent, memoryPeak, oomKills, tempFree, uploadedBytes,
    spoolBytes, spoolFiles, otherStagedBytes, otherStagedFiles] = fields.map(Number);
  const stagedBytes = spoolBytes + otherStagedBytes;
  const stagedFiles = spoolFiles + otherStagedFiles;
  const result = { phase, time: new Date().toISOString(), memoryCurrent, memoryPeak, oomKills,
    tempFree, uploadedBytes, stagedBytes, stagedFiles, spoolBytes, spoolFiles };
  report.samples.push(result);
  return result;
}

async function digest(stream) {
  const hash = createHash('sha256');
  let length = 0;
  for await (const chunk of stream) {
    hash.update(chunk);
    length += chunk.byteLength;
  }
  return { sha256: hash.digest('hex'), size: length };
}

async function prepare(directory, name, paddingMiB) {
  const source = path.resolve('e2e/fixtures/motion.mp4');
  const destination = path.join(directory, name);
  await copyFile(source, destination);
  const cursor = (await stat(source)).size;
  const atomSize = paddingMiB * 1024 * 1024;
  const atomHeader = Buffer.alloc(8);
  atomHeader.writeUInt32BE(atomSize);
  atomHeader.write('free', 4);
  // A valid trailing ISO BMFF free atom exercises upload volume while keeping
  // the small source video decodable and avoiding a large committed fixture.
  const file = await open(destination, 'r+');
  try {
    await file.write(atomHeader, 0, atomHeader.length, cursor);
    await file.truncate(cursor + atomSize);
  } finally {
    await file.close();
  }
  return { name, path: destination, ...await digest(createReadStream(destination)) };
}

async function upload(fixture, auth) {
  const boundary = 'postmill-resource-' + randomUUID();
  const head = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' +
    fixture.name + '"\r\nContent-Type: video/mp4\r\n\r\n');
  const tail = Buffer.from('\r\n--' + boundary + '--\r\n');
  async function* multipart() {
    yield head;
    for await (const chunk of createReadStream(fixture.path, { highWaterMark: 1024 * 1024 })) {
      await delay(30);
      yield chunk;
    }
    yield tail;
  }
  const response = await fetch(base + '/api/files/upload-simple', {
    method: 'POST', body: Readable.from(multipart()), duplex: 'half',
    headers: { ...auth, 'content-type': 'multipart/form-data; boundary=' + boundary,
      'content-length': String(head.length + fixture.size + tail.length) },
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 201, 'Authenticated original upload must commit');
  const uploaded = await response.json();
  assert.match(uploaded.id ?? '', /^[a-z0-9-]{1,128}$/i);
  const url = new URL(uploaded.path, base);
  assert.equal(url.origin, base);
  assert.match(url.pathname, /^\/uploads\//);
  return { id: uploaded.id, url };
}

const directory = path.join(root, 'losa-upload-probe-' + randomUUID());
let browser;
let collect;
let sampling = false;
try {
  await mkdir(directory, { mode: 0o700 });
  const { chromium } = createRequire(path.resolve('e2e/package.json'))('@playwright/test');
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(base + '/auth/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[name="email"]').fill('owner-ci@losa247.internal');
  await page.locator('input[name="password"]').fill('Losa247!CiStrongPass99');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'), { timeout: 20000 });
  const cookies = await context.cookies(base);
  const csrf = cookies.find(({ name }) => name === 'csrf_token');
  assert.ok(csrf);
  const auth = {
    cookie: cookies.map(({ name, value }) => name + '=' + value).join('; '),
    'x-csrf-token': decodeURIComponent(csrf.value),
  };
  const availability = await context.request.get(base + '/api/files/drive-uploads/availability');
  assert.equal(availability.status(), 200);
  assert.deepEqual(await availability.json(), { enabled: false, ready: false });
  await browser.close();
  browser = undefined;

  const fixtures = await Promise.all([
    prepare(directory, 'resource-probe-a.mp4', 32),
    prepare(directory, 'resource-probe-b.mp4', 64),
  ]);
  const before = await sample('before');
  let samplingError;
  sampling = true;
  collect = (async () => {
    while (sampling) {
      await delay(100);
      if (sampling) await sample('concurrent');
    }
  })().catch((error) => { samplingError = error; });
  const outcomes = await Promise.allSettled(fixtures.map((fixture) => upload(fixture, auth)));
  sampling = false;
  await collect;
  if (samplingError) throw samplingError;
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status === 'rejected') throw outcome.reason;
    const { id, url } = outcome.value;
    const { name, size, sha256 } = fixtures[index];
    const read = await fetch(base + '/api/files/by-ids?ids=' + encodeURIComponent(id), {
      headers: auth, signal: AbortSignal.timeout(5000),
    });
    assert.equal(read.status, 200);
    const { results } = await read.json();
    assert.equal(results.length, 1);
    assert.equal(results[0].id, id);
    assert.equal(results[0].fileSize, size);
    const response = await fetch(url, { headers: auth, signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /private/);
    assert.ok(response.body);
    const downloaded = await digest(response.body);
    assert.deepEqual(downloaded, { size, sha256 });
    report.files.push({ name, ...downloaded });
  }

  let after = await sample('after');
  for (let attempt = 0; attempt < 20 && after.stagedFiles > before.stagedFiles; attempt++) {
    await delay(500);
    after = await sample('cleanup');
  }
  const concurrent = report.samples.filter(({ phase }) => phase === 'concurrent');
  assert.ok(concurrent.some(({ spoolFiles }) => spoolFiles >= before.spoolFiles + 2),
    'At least one sample must observe both uploads on disk');
  assert.equal(after.oomKills, before.oomKills);
  assert.equal(after.stagedFiles, before.stagedFiles);
  assert.equal(after.stagedBytes, before.stagedBytes);
  report.measurement = {
    baselineMemoryBytes: before.memoryCurrent,
    peakSampledUploadMemoryBytes: Math.max(...concurrent.map(({ memoryCurrent }) => memoryCurrent)),
    peakSampledUploadSpoolBytes: Math.max(...concurrent.map(({ spoolBytes }) => spoolBytes)),
    minSampledTempFreeBytes: Math.min(...report.samples.map(({ tempFree }) => tempFree)),
  };
  assert.equal((await fetch(base + '/api/health/ready', { signal: AbortSignal.timeout(5000) })).status, 200);
  report.result = 'PASS';
} finally {
  sampling = false;
  await collect;
  await browser?.close();
  await rm(directory, { force: true, recursive: true });
  await mkdir(path.dirname(evidence), { recursive: true });
  await writeFile(evidence, JSON.stringify(report, null, 2) + '\n');
}
