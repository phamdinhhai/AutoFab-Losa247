import { Global, Module } from '@nestjs/common';
import { CustomFileValidationPipe } from '@postmill-ai/nestjs-libraries/upload/custom.upload.validation';
import { StorageService } from '@postmill-ai/nestjs-libraries/database/prisma/storage/storage.service';
import { StorageRepository } from '@postmill-ai/nestjs-libraries/database/prisma/storage/storage.repository';
import { DriveStorageConnectionService } from '@postmill-ai/nestjs-libraries/database/prisma/storage/drive-storage-connection.service';

@Global()
@Module({
  providers: [
    CustomFileValidationPipe,
    StorageService,
    StorageRepository,
    DriveStorageConnectionService,
  ],
  exports: [
    CustomFileValidationPipe,
    StorageService,
    StorageRepository,
    DriveStorageConnectionService,
  ],
})
export class UploadModule {}
