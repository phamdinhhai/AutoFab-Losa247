import { ConflictException } from '@nestjs/common';
import type { MultipartUpload } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { DriveManagedUploadService } from './drive-managed-upload.service';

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
    findDriveIntent: vi.fn(async () => row),
    reserveDriveIntent: vi.fn(async (_scope, values) => {
      row = { ...values, ...scope, state: 'reserved', nextByte: 0, resultFileId: null, secretSessionCiphertext: null };
      return row;
    }),
    claimDriveIntent: vi.fn(async (_scope, claimId) => row ? { ...row, claimId } : null),
    commitDriveProgress: vi.fn(async (_scope, _claim, patch) => {
      row = { ...row!, ...patch };
      return row;
    }),
    finalizeDriveIntent: vi.fn(async () => {
      row = { ...row!, state: 'completed', nextByte: input.size, resultFileId: fileId, secretSessionCiphertext: null };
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
    writeManagedOriginalChunk: vi.fn(async () => ({ status: 'VERIFIED', receipt })),
    reconcileManagedOriginal: vi.fn(async () => ({ status: 'VERIFIED', receipt })),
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
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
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

  it('checks first chunk signature before opening a Drive upload', async () => {
    const { service, provider } = setup();
    await service.begin(orgId, actorId, input);
    await expect(service.uploadChunk(scope, 0, request(Buffer.alloc(image.length, 1)))).rejects.toMatchObject({
      response: { code: 'DRIVE_UPLOAD_SIGNATURE_MISMATCH' },
    });
    expect(provider.startManagedOriginal).not.toHaveBeenCalled();
  });
});
