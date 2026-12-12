import {
  type CallHandler,
  ConflictException,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Logger,
  mixin,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { diskStorage } from 'multer';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defer, lastValueFrom } from 'rxjs';
import { isMarketingCore } from '@postmill-ai/nestjs-libraries/feature-flags/product-profile';
import { isDriveManagedUploadEnabled } from '@postmill-ai/nestjs-libraries/database/prisma/storage/drive-managed-rollout';
import { assertStorageHeadroom } from '@postmill-ai/nestjs-libraries/upload/storage-headroom';
import { UPLOAD_LIMITS } from '@postmill-ai/nestjs-libraries/upload/upload-limits';

const logger = new Logger('UploadSpool');
const maxActiveUploads = 2;
const uploadDirectories = new WeakMap<Request, string>();
let activeUploads = 0;
let reservedBytes = 0;

const diskUpload = FileInterceptor('file', {
  storage: diskStorage({
    destination: (request, _file, done) => {
      const directory = uploadDirectories.get(request);
      if (!directory) {
        return done(new Error('Upload spool directory is unavailable'), '');
      }
      done(null, directory);
    },
  }),
  limits: {
    fileSize: UPLOAD_LIMITS.maxBytes,
    fields: 8,
    fieldSize: 64 * 1024,
    files: 1,
    parts: 9,
  },
});

const legacyServerDirectory = join(tmpdir(), 'postmill-uploads');
const legacyServerUpload = FileInterceptor('file', {
  storage: diskStorage({
    destination: (_request, _file, done) => {
      void mkdir(legacyServerDirectory, { recursive: true }).then(
        () => done(null, legacyServerDirectory),
        (error: Error) => done(error, legacyServerDirectory),
      );
    },
  }),
  limits: { fileSize: UPLOAD_LIMITS.maxBytes },
});
const legacySimpleUpload = FileInterceptor('file', {
  limits: { fileSize: UPLOAD_LIMITS.maxBytes },
});

export function assertLegacyFileUploadAllowed(organizationId: string | undefined) {
  if (isDriveManagedUploadEnabled(organizationId)) {
    throw new ConflictException({ code: 'DRIVE_MANAGED_UPLOAD_REQUIRED' });
  }
}

export function UploadSpoolInterceptor(mode: 'server' | 'simple'): Type<NestInterceptor> {
  class ProfileUpload implements NestInterceptor {
    private readonly disk = new diskUpload();
    private readonly legacy = mode === 'server' ? new legacyServerUpload() : new legacySimpleUpload();

    intercept(context: ExecutionContext, next: CallHandler) {
      const request = context.switchToHttp().getRequest<Request & { org?: { id: string } }>();
      assertLegacyFileUploadAllowed(request.org?.id);
      if (!isMarketingCore()) return this.legacy.intercept(context, next);

      // Keep the reservation through both Multer parsing and the handler. The
      // file can still be in use while storage returns or after a client disconnects.
      return defer(async () => {
        if (activeUploads >= maxActiveUploads) {
          throw new HttpException({
            code: 'UPLOAD_SPOOL_BUSY',
            message: 'C\u00f3 nhi\u1ec1u t\u1ec7p \u0111ang \u0111\u01b0\u1ee3c t\u1ea3i l\u00ean. H\u00e3y th\u1eed l\u1ea1i.',
          }, HttpStatus.SERVICE_UNAVAILABLE);
        }

        const contentLength = Number(request.headers['content-length']);
        const bytes = Number.isSafeInteger(contentLength) && contentLength > 0
          ? Math.min(contentLength, UPLOAD_LIMITS.maxBytes)
          : UPLOAD_LIMITS.maxBytes;
        activeUploads++;
        reservedBytes += bytes;
        let directory: string | undefined;
        try {
          await assertStorageHeadroom(tmpdir(), reservedBytes);
          directory = await mkdtemp(join(tmpdir(), 'postmill-upload-'));
          if (request.destroyed) throw new HttpException('Upload cancelled', HttpStatus.BAD_REQUEST);
          uploadDirectories.set(request, directory);
          // Nest runs file and body validation inside next.handle(). Cleaning in
          // the controller alone misses rejected DTOs and parser failures.
          return await lastValueFrom(await this.disk.intercept(context, next));
        } finally {
          uploadDirectories.delete(request);
          try {
            if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3 });
          } catch {
            logger.warn('Could not remove a temporary upload directory');
          } finally {
            activeUploads--;
            reservedBytes -= bytes;
          }
        }
      });
    }
  }

  return mixin(ProfileUpload);
}
