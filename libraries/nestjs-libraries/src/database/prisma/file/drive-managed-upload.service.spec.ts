import { ConflictException } from '@nestjs/common';
import type { MultipartUpload } from '@prisma/client';
import type { ManagedOriginalWriteCapability } from '@postmill-ai/provider-kernel';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { DriveManagedUploadService } from './drive-managed-upload.service';

const { fetchDrive } = vi.hoisted(() => ({ fetchDrive: vi.fn() }));
vi.mock('@postmill-ai/nestjs-libraries/dtos/webhooks/safe.fetch', () => ({ safeFetch: fetchDrive }));

const commandId = '67272a87-072d-4316-b997-141ed45004ca';
const orgId = 'org-a';
const actorId = 'actor-a';
const fileId = '9359a4ec-b688-4ba8-a960-50ef5bd97b64';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNwAAAABJRU5ErkJggg==', 'base64');
const sha256 = createHash('sha256').update(image).digest('hex');
const input = { commandId, name: 'original.png', mime: 'image/png', size: image.length, sha256 };
const scope = { organizationId: orgId, actorId, uploadId: commandId };
const receipt = {
  fileId: 'remote-file', version: '1', mime: input.mime, size: input.size, sha256,
  locator: 'drive-object:v1:remote-file:1:' + input.size + ':' + sha256,
};

function request(bytes: Buffer) {
  return Object.assign(Readable.from([bytes]), {
    headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) },
  }) as unknown as IncomingMessage;
}

function setup() {
  let row: MultipartUpload | null = null;
  const repo = {
    assertDriveCapacity: vi.fn().mockResolvedValue(undefined),
    findDriveIntent: vi.fn(async () => row),
    reserveDriveIntent: vi.fn(async (commandScope, values) => {
      if (row?.uploadId === commandScope.uploadId) return row;
      row = { ...values, ...commandScope, state: 'reserved', nextByte: 0, resultFileId: null, secretSessionCiphertext: null };
      return row;
    }),
    claimDriveIntent: vi.fn(async (_scope, claimId) => row ? { ...row, claimId } : null),
    commitDriveProgress: vi.fn(async (_scope, _claim, patch) => {
      row = { ...row!, ...patch };
      return row;
    }),
    finalizeDriveIntent: vi.fn(async (commandScope, _claim, verified) => {
      row = { ...row!, state: 'completed', nextByte: verified.size, resultVersion: verified.version,
        resultFileId: commandScope.uploadId.startsWith('snapshot-') ? null : fileId, secretSessionCiphertext: null };
      return row;
    }),
    releaseDriveIntent: vi.fn(async () => row),
  };
  const grant = { connectionId: 'config-id', rootId: 'root-id', version: 'v1', accessToken: 'short-lived-token' };
  const drive = {
    status: vi.fn(async () => ({ configured: true, rootAccess: 'WRITABLE' })),
    resolveManagedUploadGrant: vi.fn(async () => grant),
    resolveReadGrant: vi.fn(async () => grant),
  };
  const provider = {
    reserveManagedOriginalId: vi.fn(async () => 'remote-file'),
    startManagedOriginal: vi.fn(async () => ({ status: 'OPEN', secretSessionUrl: 'sensitive-provider-url' })),
    writeManagedOriginalChunk: vi.fn<ManagedOriginalWriteCapability['writeManagedOriginalChunk']>(async () => ({ status: 'VERIFIED', receipt })),
    reconcileManagedOriginal: vi.fn<ManagedOriginalWriteCapability['reconcileManagedOriginal']>(async () => ({ status: 'VERIFIED', receipt })),
  };
  const providers = { resolveProvider: vi.fn(() => ({ capability: provider })) };
  const crypto = {
    encrypt: vi.fn((data: string) => 'cipher:' + data),
    decrypt: vi.fn((data: string) => data.slice(7)),
  };
  const service = new DriveManagedUploadService(repo as never, drive as never, providers as never, crypto as never);
  return { service, repo, provider, drive };
}

describe('DriveManagedUploadService', () => {
  beforeEach(() => {
    fetchDrive.mockReset();
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    vi.stubEnv('DRIVE_MANAGED_PILOT_ORGANIZATION_ID', orgId);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('keeps uploads disabled before the rollout flag is set', async () => {
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'false');
    const { service, repo, drive } = setup();
    await expect(service.availability(orgId)).resolves.toEqual({ enabled: false, ready: false });
    await expect(service.begin(orgId, actorId, input)).rejects.toMatchObject({ status: 404 });
    expect(repo.reserveDriveIntent).not.toHaveBeenCalled();
    expect(drive.status).not.toHaveBeenCalled();
  });

  it('does not probe or reserve storage for an organization outside the pilot', async () => {
    const { service, repo, drive } = setup();
    await expect(service.availability('other-org')).resolves.toEqual({ enabled: false, ready: false });
    await expect(service.begin('other-org', actorId, input)).rejects.toMatchObject({ status: 404 });
    expect(repo.findDriveIntent).not.toHaveBeenCalled();
    expect(drive.status).not.toHaveBeenCalled();
  });

  it('recovers a generated image after lost Drive acknowledgement without resending its bytes', async () => {
    const { service, repo, provider } = setup();
    const execution = { organizationId: orgId, actorId, executionId: 'execution-1' };
    const storagePin = await service.prepareGeneratedImage(orgId);
    expect(storagePin).toEqual({ connectionId: 'config-id', rootId: 'root-id', version: 'v1', fileId: 'remote-file' });
    await expect(service.reconcileGeneratedImage(execution)).resolves.toEqual({ status: 'NO_INTENT' });
    provider.writeManagedOriginalChunk.mockRejectedValueOnce(new Error('lost response'));
    const generated = { ...execution, name: 'generated.png', mime: 'image/png', bytes: image, storagePin };
    await expect(service.storeGeneratedImage(generated)).rejects.toThrow('lost response');
    expect(repo.reserveDriveIntent).toHaveBeenCalledWith({ organizationId: orgId, actorId, uploadId: 'ai-image-execution-1' },
      expect.objectContaining({ key: 'remote-file', fileHash: sha256, totalSize: image.length }));
    const result = {
      fileId, path: `/files/drive-uploads/originals/${fileId}`, name: 'generated.png', mime: 'image/png',
      checksum: sha256, size: image.length,
    };
    await expect(service.reconcileGeneratedImage(execution)).resolves.toEqual({ status: 'VERIFIED', result });
    await expect(service.reconcileGeneratedImage(execution)).resolves.toEqual({ status: 'VERIFIED', result });
    expect(repo.finalizeDriveIntent).toHaveBeenCalledTimes(1);
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledTimes(1);
    expect(provider.reconcileManagedOriginal).toHaveBeenCalledTimes(1);
  });

  it('bounds generated image chunks and halts on a confirmed incomplete session when bytes are gone', async () => {
    const { service, repo, provider } = setup();
    const firstChunk = 4 * 1024 * 1024;
    const bytes = Buffer.concat([image, Buffer.alloc(firstChunk)]);
    const execution = { organizationId: orgId, actorId, executionId: 'execution-2' };
    const storagePin = await service.prepareGeneratedImage(orgId);
    provider.writeManagedOriginalChunk.mockResolvedValueOnce({ status: 'INCOMPLETE', nextByte: firstChunk });
    provider.writeManagedOriginalChunk.mockRejectedValueOnce(new Error('lost response'));
    await expect(service.storeGeneratedImage({ ...execution, name: 'generated.png', mime: 'image/png', bytes, storagePin }))
      .rejects.toThrow('lost response');
    expect(provider.writeManagedOriginalChunk.mock.calls.map(([, , offset, chunk]) => [offset, chunk.length]))
      .toEqual([[0, firstChunk], [firstChunk, image.length]]);
    provider.reconcileManagedOriginal.mockResolvedValueOnce({ status: 'INCOMPLETE', nextByte: firstChunk });
    await expect(service.reconcileGeneratedImage(execution)).resolves.toEqual({ status: 'INCOMPLETE' });
    expect(repo.releaseDriveIntent).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), { state: 'failed', nextByte: firstChunk });
    expect(repo.finalizeDriveIntent).not.toHaveBeenCalled();
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledTimes(2);
  });

  it('settles the storage failure for a generated image whose upload session was never persisted', async () => {
    const { service, repo, provider } = setup();
    const execution = { organizationId: orgId, actorId, executionId: 'execution-session-lost' };
    const storagePin = await service.prepareGeneratedImage(orgId);
    provider.startManagedOriginal.mockRejectedValueOnce(new Error('lost session response'));
    await expect(service.storeGeneratedImage({ ...execution, name: 'generated.png', mime: 'image/png', bytes: image, storagePin }))
      .rejects.toThrow('lost session response');
    provider.reconcileManagedOriginal.mockResolvedValueOnce({ status: 'UNRESOLVED', reason: 'OBJECT_NOT_VISIBLE' });

    await expect(service.reconcileGeneratedImage(execution)).resolves.toEqual({ status: 'INCOMPLETE' });
    expect(repo.releaseDriveIntent).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), { state: 'failed', nextByte: 0 });
    expect(provider.startManagedOriginal).toHaveBeenCalledOnce();
    expect(provider.writeManagedOriginalChunk).not.toHaveBeenCalled();
    expect(repo.finalizeDriveIntent).not.toHaveBeenCalled();
  });

  it('rejects a changed Drive root before reserving an AI image upload', async () => {
    const { service, repo, provider, drive } = setup();
    const storagePin = await service.prepareGeneratedImage(orgId);
    drive.resolveReadGrant.mockResolvedValueOnce({ ...storagePin, rootId: 'changed-root', accessToken: 'short-lived-token' });
    await expect(service.storeGeneratedImage({ organizationId: orgId, actorId, executionId: 'execution-3',
      name: 'generated.png', mime: 'image/png', bytes: image, storagePin })).rejects.toMatchObject({
      response: { code: 'DRIVE_UPLOAD_ROOT_CHANGED' },
    });
    expect(repo.reserveDriveIntent).not.toHaveBeenCalled();
    expect(provider.startManagedOriginal).not.toHaveBeenCalled();
  });

  it('pins a command to its content and publishes only a verified File ID', async () => {
    const { service, repo, provider } = setup();
    await expect(service.begin(orgId, actorId, input)).resolves.toEqual({
      commandId, status: 'UPLOADING', nextByte: 0, fileId: null,
    });
    await service.begin(orgId, actorId, input);
    expect(provider.reserveManagedOriginalId).toHaveBeenCalledOnce();
    await expect(service.begin(orgId, actorId, { ...input, name: 'other.png' })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.uploadChunk(scope, 0, request(image))).resolves.toEqual({
      commandId, status: 'READY_VERIFIED', nextByte: input.size, fileId,
    });
    expect(repo.commitDriveProgress).toHaveBeenNthCalledWith(1, scope, expect.any(String), { state: 'unknown' });
    expect(repo.commitDriveProgress).toHaveBeenNthCalledWith(2, scope, expect.any(String), {
      state: 'uploading', secretSessionCiphertext: 'cipher:sensitive-provider-url',
    });
    expect(repo.finalizeDriveIntent).toHaveBeenCalledWith(scope, expect.any(String), receipt);
    await service.uploadChunk(scope, 0, request(image));
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledOnce();
  });

  it('preserves a lost-response intent and reconciles instead of replaying bytes', async () => {
    const { service, repo, provider } = setup();
    provider.writeManagedOriginalChunk.mockRejectedValueOnce(new Error('connection closed'));
    await service.begin(orgId, actorId, input);
    await expect(service.uploadChunk(scope, 0, request(image))).rejects.toThrow('connection closed');
    await expect(service.uploadChunk(scope, 0, request(image))).rejects.toMatchObject({
      response: { code: 'DRIVE_UPLOAD_RECONCILE', nextByte: 0 },
    });
    await expect(service.reconcile(scope)).resolves.toMatchObject({ status: 'READY_VERIFIED', fileId });
    expect(provider.reconcileManagedOriginal).toHaveBeenCalledWith(
      expect.objectContaining({ fileId: receipt.fileId, sha256 }), 'sensitive-provider-url',
      'short-lived-token', expect.any(AbortSignal),
    );
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledOnce();
    expect(repo.finalizeDriveIntent).toHaveBeenCalledOnce();
  });

  it('reopens the same reserved Drive object when session creation acknowledgement is lost', async () => {
    const { service, provider, repo } = setup();
    provider.startManagedOriginal
      .mockRejectedValueOnce(new Error('lost session response'))
      .mockResolvedValueOnce({ status: 'OPEN', secretSessionUrl: 'reopened-session' });
    provider.reconcileManagedOriginal.mockResolvedValueOnce({ status: 'UNRESOLVED', reason: 'OBJECT_NOT_VISIBLE' });
    await service.begin(orgId, actorId, input);
    await expect(service.uploadChunk(scope, 0, request(image))).rejects.toThrow('lost session response');
    await expect(service.reconcile(scope)).resolves.toMatchObject({ status: 'UPLOADING', nextByte: 0 });
    expect(provider.startManagedOriginal).toHaveBeenCalledTimes(2);
    expect(repo.commitDriveProgress).toHaveBeenLastCalledWith(scope, expect.any(String), {
      state: 'uploading', nextByte: 0, secretSessionCiphertext: 'cipher:reopened-session',
    });
  });

  it('checks first chunk signature before opening a Drive upload', async () => {
    const { service, provider } = setup();
    await service.begin(orgId, actorId, input);
    await expect(service.uploadChunk(scope, 0, request(Buffer.alloc(image.length, 1)))).rejects.toMatchObject({
      response: { code: 'DRIVE_UPLOAD_SIGNATURE_MISMATCH' },
    });
    expect(provider.startManagedOriginal).not.toHaveBeenCalled();
  });

  it('recovers a text snapshot after a lost response without writing it a second time', async () => {
    const { service, provider, repo } = setup();
    const text = 'Bản nháp\n';
    const bytes = Buffer.from(text, 'utf8');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const snapshot = { id: commandId, organizationId: orgId, actorId, name: 'draft-2-approved.txt', sha256: digest, text };
    const verified = { ...receipt, mime: 'text/plain', sha256: digest, size: bytes.length };
    provider.writeManagedOriginalChunk.mockRejectedValueOnce(new Error('connection closed'));
    provider.reconcileManagedOriginal.mockResolvedValueOnce({ status: 'VERIFIED', receipt: verified });
    await expect(service.projectTextSnapshot(snapshot)).rejects.toThrow('connection closed');
    const expected = { storageConfigId: 'config-id', rootId: 'root-id', fileId: 'remote-file', version: '1', sha256: digest };
    await expect(service.projectTextSnapshot(snapshot)).resolves.toEqual(expected);
    await expect(service.projectTextSnapshot(snapshot)).resolves.toEqual(expected);
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mime: 'text/plain', sha256: digest }), 'sensitive-provider-url', 0, bytes,
      'short-lived-token', expect.any(AbortSignal),
    );
    expect(repo.reserveDriveIntent).toHaveBeenCalledOnce();
    expect(repo.finalizeDriveIntent).toHaveBeenCalledExactlyOnceWith(
      { ...scope, uploadId: 'snapshot-' + commandId }, expect.any(String), verified,
    );
  });
});


describe('DriveManagedUploadService link imports', () => {
  const link = 'https://drive.google.com/file/d/source-file/view?resourcekey=protected-key';
  const sourceMetadata = () => Response.json({
    id: 'source-file', mimeType: 'image/png', size: String(image.length), sha256Checksum: sha256,
    version: '2', trashed: false, capabilities: { canDownload: true, canCopy: true },
  });
  const describeSource = () => fetchDrive.mockResolvedValueOnce(sourceMetadata())
    .mockResolvedValueOnce(new Response(new Uint8Array(image))).mockResolvedValueOnce(sourceMetadata());
  const beginImport = (service: DriveManagedUploadService) =>
    service.beginImport(orgId, actorId, { commandId, name: input.name, link });

  beforeEach(() => {
    fetchDrive.mockReset();
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    vi.stubEnv('DRIVE_MANAGED_PILOT_ORGANIZATION_ID', orgId);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('persists a protected source proof and passes one bounded chunk to the verified writer', async () => {
    const { service, repo, provider } = setup();
    describeSource();
    await expect(beginImport(service)).resolves.toMatchObject({ status: 'UPLOADING' });
    await beginImport(service);
    expect(fetchDrive).toHaveBeenCalledTimes(3);
    expect(repo.reserveDriveIntent).toHaveBeenCalledOnce();
    expect(repo.reserveDriveIntent.mock.calls[0][1].driveSourceCiphertext).toContain('cipher:');
    const proof = JSON.parse(repo.reserveDriveIntent.mock.calls[0][1].driveSourceCiphertext.slice(7));
    expect(proof).toMatchObject({ source: { fileId: 'source-file', resourceKey: 'protected-key' }, sha256, version: '2' });
    fetchDrive.mockResolvedValueOnce(sourceMetadata()).mockResolvedValueOnce(new Response(new Uint8Array(image)))
      .mockResolvedValueOnce(sourceMetadata()).mockResolvedValueOnce(sourceMetadata());
    await expect(service.advanceImport(scope)).resolves.toMatchObject({ status: 'READY_VERIFIED', fileId });
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledWith(
      expect.objectContaining({ fileId: receipt.fileId, sha256 }), 'sensitive-provider-url', 0, image,
      'short-lived-token', expect.any(AbortSignal),
    );
    expect(repo.finalizeDriveIntent).toHaveBeenCalledOnce();
    await expect(service.reconcile(scope)).rejects.toMatchObject({ status: 404 });
    await expect(service.uploadChunk(scope, 0, request(image))).rejects.toMatchObject({ status: 404 });
  });

  it('holds a verified destination if source permission is revoked before Db finalization', async () => {
    const { service, repo, provider } = setup();
    describeSource();
    await beginImport(service);
    fetchDrive.mockResolvedValueOnce(sourceMetadata()).mockResolvedValueOnce(new Response(new Uint8Array(image)))
      .mockResolvedValueOnce(sourceMetadata()).mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(service.advanceImport(scope)).rejects.toMatchObject({ response: { code: 'DRIVE_IMPORT_REFERENCE_ONLY' } });
    expect(repo.finalizeDriveIntent).not.toHaveBeenCalled();
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledOnce();
    fetchDrive.mockResolvedValueOnce(sourceMetadata());
    await expect(service.advanceImport(scope)).resolves.toMatchObject({ status: 'READY_VERIFIED', fileId });
    expect(provider.writeManagedOriginalChunk).toHaveBeenCalledOnce();
    expect(provider.reconcileManagedOriginal).toHaveBeenCalledOnce();
  });
});
