import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const [fixturePath, uploadsDirectory] = process.argv.slice(2);
const { draft, brand, review, revisions, files } = JSON.parse(readFileSync(fixturePath, 'utf8'));
const restoredUploads = realpathSync(uploadsDirectory);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

assert.equal(brand.id, draft.brandId);
assert.equal(brand.name, 'Thương hiệu Khoá học CI');
assert.equal(brand.language, 'vi');
assert.equal(draft.content, 'Đã bổ sung ngày công bố.');
assert.deepEqual(revisions.map((item) => item.revision), [1, 2]);
assert.equal(revisions[0].material.content, 'Nội dung gốc cần duyệt.');
assert.equal(revisions[1].material.content, draft.content);
assert.equal(review.status, 'APPROVED');
assert.equal(review.revision, draft.revision);
assert.ok(review.decidedById && review.decidedById !== review.submittedById);
assert.match(review.materialHash, /^[a-f0-9]{64}$/);
assert.equal(review.receipt.status, 'MANUAL_REPORTED');
assert.equal(review.receipt.url, 'https://example.invalid/marketing/published-ci-fixture');
assert.equal(review.target.url, 'https://example.invalid/marketing');
assert.deepEqual(review.material.attachments.map((entry) => entry.name), [
  'motion.mp4', 'asymmetric-8x2.png',
]);
assert.equal(files.length, review.material.attachments.length);

for (const attachment of review.material.attachments) {
  const file = files.find((value) => value.id === attachment.fileId);
  assert.equal(file?.path, attachment.path);
  const pathname = decodeURIComponent(new URL(file.path, 'http://localhost:4007').pathname);
  assert.ok(pathname.startsWith('/uploads/'));
  const restoredFile = realpathSync(path.resolve(restoredUploads, pathname.slice('/uploads/'.length)));
  assert.ok(restoredFile.startsWith(restoredUploads + path.sep));
  const bytes = readFileSync(restoredFile);
  assert.equal(bytes.length, attachment.size);
  assert.equal(digest(bytes), attachment.checksum);
  assert.equal(digest(bytes), digest(readFileSync(path.join('e2e/fixtures', attachment.name))));
}

console.log('Recovered synthetic brand, draft history, approved material, manual receipt and both original media files');
