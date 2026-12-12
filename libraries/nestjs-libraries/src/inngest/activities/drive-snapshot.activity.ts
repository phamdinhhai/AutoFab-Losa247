import { HttpException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ContentDraftService } from '../../database/prisma/content-drafts/content-draft.service';
import { DriveManagedUploadService } from '../../database/prisma/file/drive-managed-upload.service';
import { isDriveManagedUploadEnabled } from '../../database/prisma/storage/drive-managed-rollout';
import { DriveStorageConnectionService } from '../../database/prisma/storage/drive-storage-connection.service';

@Injectable()
export class DriveSnapshotActivity {
  constructor(private readonly drafts: ContentDraftService, private readonly uploads: DriveManagedUploadService,
    private readonly storage: DriveStorageConnectionService) {}

  async projectPending() {
    const organizationId = process.env.DRIVE_MANAGED_PILOT_ORGANIZATION_ID;
    if (!organizationId || !isDriveManagedUploadEnabled(organizationId)) return;
    const storage = await this.storage.status(organizationId);
    if (!storage.configured || storage.rootAccess !== 'WRITABLE') return;
    const pending = await this.drafts.listPendingDriveSnapshots(organizationId, new Date(), 3);
    for (const { id } of pending) {
      const claimId = randomUUID();
      const now = new Date();
      const snapshot = await this.drafts.claimDriveSnapshot(id, claimId, now, new Date(now.getTime() + 180_000));
      if (!snapshot) continue;
      let failureCode: string;
      try {
        const receipt = await this.uploads.projectTextSnapshot(snapshot);
        if (await this.drafts.finishDriveSnapshot(id, claimId, receipt)) continue;
        failureCode = 'DRIVE_SNAPSHOT_RECEIPT_FENCE';
      } catch (error) {
        const body = error instanceof HttpException ? error.getResponse() : null;
        failureCode = body && typeof body === 'object' && 'code' in body && typeof body.code === 'string' &&
          /^DRIVE_[A-Z0-9_]{1,57}$/.test(body.code) ? body.code : 'DRIVE_SNAPSHOT_UNAVAILABLE';
      }
      await this.defer(id, claimId, snapshot.attempts, failureCode);
    }
  }

  private defer(id: string, claimId: string, attempts: number, code: string) {
    const minutes = Math.min(60, 2 ** Math.min(attempts, 6));
    return this.drafts.retryDriveSnapshot(id, claimId, code, new Date(Date.now() + minutes * 60_000));
  }
}
