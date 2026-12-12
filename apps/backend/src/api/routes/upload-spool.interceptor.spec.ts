import { type ExecutionContext, HttpException } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { defer } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertStorageHeadroom } from '@postmill-ai/nestjs-libraries/upload/storage-headroom';
import { UploadSpoolInterceptor } from './upload-spool.interceptor';

vi.mock('@postmill-ai/nestjs-libraries/upload/storage-headroom', () => ({
  assertStorageHeadroom: vi.fn().mockResolvedValue(undefined),
}));

type UploadRequest = IncomingMessage & { file?: Express.Multer.File; org?: { id: string } };

async function withUploadServer(
  handle: (request: UploadRequest) => Promise<void>,
  run: (upload: (form: FormData) => Promise<Response>) => Promise<void>,
  mode: 'simple' | 'server' = 'simple',
  organizationId = 'org-1',
) {
  const Interceptor = UploadSpoolInterceptor(mode);
  const interceptor = new Interceptor();
  const server = createServer(async (request: UploadRequest, response) => {
    request.org = { id: organizationId };
    const context = {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as ExecutionContext;
    const next = { handle: () => defer(() => handle(request)) };
    try {
      const result = await interceptor.intercept(context, next);
      result.subscribe({
        complete: () => response.writeHead(204).end(),
        error: (error) => respondWithError(error),
      });
    } catch (error) {
      respondWithError(error);
    }

    function respondWithError(error: unknown) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      const body = error instanceof HttpException
        ? JSON.stringify(error.getResponse())
        : JSON.stringify({ message: error instanceof Error ? error.message : 'Upload failed' });
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(body);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run((form) => fetch(`http://127.0.0.1:${port}`, { method: 'POST', body: form }));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function fixture(filename = 'original.mp4') {
  const form = new FormData();
  form.append('file', new Blob([Uint8Array.from([1, 2, 3, 4])], { type: 'video/mp4' }), filename);
  return form;
}

describe('original upload spool', () => {
  beforeEach(() => {
    vi.stubEnv('PRODUCT_PROFILE', 'MARKETING_CORE');
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'false');
    vi.clearAllMocks();
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([true, false])('spools exact bytes and cleans up when downstream validation succeeds=%s', async (valid) => {
    let stagedPath: string | undefined;
    let stagedBytes: Buffer | undefined;
    let hadBuffer = false;
    await withUploadServer(async ({ file }) => {
      stagedPath = file?.path;
      hadBuffer = Boolean(file?.buffer);
      if (stagedPath) stagedBytes = await readFile(stagedPath);
      if (!valid) throw new HttpException('One form field was invalid', 400);
    }, async (upload) => {
      const result = await upload(fixture());
      expect(result.status).toBe(valid ? 204 : 400);
      expect(stagedPath).toBeTruthy();
      expect(hadBuffer).toBe(false);
      expect(stagedBytes).toEqual(Buffer.from([1, 2, 3, 4]));
      await expect(readFile(stagedPath!)).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });

  it('bounds concurrent spool reservations and releases both slots after downstream work', async () => {
    const ready = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let started = 0;
    const observedPaths: string[] = [];
    await withUploadServer(async ({ file }) => {
      observedPaths.push(file!.path);
      if (++started === 2) ready.resolve();
      await release.promise;
    }, async (upload) => {
      const accepted = [upload(fixture('one.mp4')), upload(fixture('two.mp4'))];
      const parsedBoth = await Promise.race([
        ready.promise.then(() => true),
        Promise.race(accepted).then(() => false),
      ]);
      try {
        expect(parsedBoth).toBe(true);
        const busy = await upload(fixture('busy.mp4'));
        expect(busy.status).toBe(503);
        expect(await busy.json()).toMatchObject({ code: 'UPLOAD_SPOOL_BUSY' });
        const [[, firstBytes], [, bothBytes]] = vi.mocked(assertStorageHeadroom).mock.calls;
        expect(bothBytes).toBeGreaterThan(firstBytes);
      } finally {
        release.resolve();
        await Promise.allSettled(accepted);
      }
      expect((await upload(fixture('retry.mp4'))).status).toBe(204);
      for (const stagedPath of observedPaths) {
        await expect(readFile(stagedPath)).rejects.toMatchObject({ code: 'ENOENT' });
      }
    });
  });

  it.each(['simple', 'server'] as const)('rejects flag-on %s upload before disk admission', async (mode) => {
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    vi.stubEnv('DRIVE_MANAGED_PILOT_ORGANIZATION_ID', 'org-1');
    const handle = vi.fn();

    await withUploadServer(handle, async (upload) => {
      const response = await upload(fixture());
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'DRIVE_MANAGED_UPLOAD_REQUIRED' });
    }, mode);

    expect(assertStorageHeadroom).not.toHaveBeenCalled();
    expect(handle).not.toHaveBeenCalled();
  });

  it('keeps original uploads available outside the configured pilot', async () => {
    vi.stubEnv('DRIVE_MANAGED_UPLOAD_ENABLED', 'true');
    vi.stubEnv('DRIVE_MANAGED_PILOT_ORGANIZATION_ID', 'org-1');
    const handle = vi.fn(async () => {});
    await withUploadServer(handle, async (upload) => {
      expect((await upload(fixture())).status).toBe(204);
    }, 'simple', 'org-2');
    expect(handle).toHaveBeenCalledOnce();
  });

  it('preserves the simple in-memory upload for local legacy callers', async () => {
    vi.stubEnv('PRODUCT_PROFILE', 'LEGACY');
    let legacyFile: Express.Multer.File | undefined;
    await withUploadServer(async ({ file }) => { legacyFile = file; }, async (upload) => {
      expect((await upload(fixture())).status).toBe(204);
      expect(legacyFile?.buffer).toEqual(Buffer.from([1, 2, 3, 4]));
      expect(legacyFile?.path).toBeUndefined();
      expect(assertStorageHeadroom).not.toHaveBeenCalled();
    });
  });
});
