import {
  Body, Controller, Get, Header, HttpCode, Param, ParseIntPipe, ParseUUIDPipe,
  Post, Put, Query, Req, StreamableFile,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsInt, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import type { Organization, User } from '@prisma/client';
import type { Request } from 'express';
import { ContentDraftService } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.service';
import { DriveManagedUploadService } from '@postmill-ai/nestjs-libraries/database/prisma/file/drive-managed-upload.service';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';
import { CheckPolicies } from '@postmill-ai/backend/services/auth/permissions/permissions.ability';
import { AuthorizationActions, Sections } from '@postmill-ai/backend/services/auth/permissions/permission.exception.class';

class BeginDriveUploadDto {
  @IsUUID('4')
  commandId!: string;

  @IsString()
  @Length(1, 255)
  name!: string;

  @Matches(/^(image|video)\/[a-z0-9.+-]{1,60}$/)
  mime!: string;

  @IsInt()
  @Min(1)
  @Max(2147483647)
  size!: number;

  @Matches(/^[a-f0-9]{64}$/)
  sha256!: string;
}

class BeginDriveImportDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID('4')
  commandId!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 2048, description: 'A Google Drive file link accessible to this workspace connection.' })
  @IsString()
  @Length(1, 2048)
  link!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 255 })
  @IsString()
  @Length(1, 255)
  name!: string;
}

class DriveUploadProgressDto {
  @ApiProperty({ type: String, format: 'uuid' })
  commandId!: string;

  @ApiProperty({ enum: ['UPLOADING', 'UNKNOWN', 'READY_VERIFIED', 'FAILED_SAFE'] })
  status!: string;

  @ApiProperty({ type: Number, minimum: 0 })
  nextByte!: number;

  @ApiProperty({ type: String, nullable: true })
  fileId!: string | null;

  @ApiPropertyOptional({ type: String })
  mime?: string;

  @ApiPropertyOptional({ enum: ['OBJECT_NOT_VISIBLE', 'SESSION_NOT_VISIBLE', 'ACCESS_DENIED', 'INTEGRITY_MISMATCH', 'PROVIDER_UNKNOWN'] })
  reason?: string;
}

@ApiTags('Files')
@Controller('/files/drive-uploads')
export class DriveManagedUploadsController {
  constructor(
    private readonly uploads: DriveManagedUploadService,
    private readonly drafts: ContentDraftService,
  ) {}

  @Get('/availability')
  @RequirePermission('media', 'create')
  @CheckPolicies([AuthorizationActions.Create, Sections.MEDIA], [AuthorizationActions.Create, Sections.STORAGE])
  availability(@GetOrgFromRequest() org: Organization) {
    return this.uploads.availability(org.id);
  }

  @Post('/')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @RequirePermission('media', 'create')
  @CheckPolicies([AuthorizationActions.Create, Sections.MEDIA], [AuthorizationActions.Create, Sections.STORAGE])
  @ApiOkResponse({ type: DriveUploadProgressDto })
  begin(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: BeginDriveUploadDto) {
    return this.uploads.begin(org.id, user.id, body);
  }

  @Post('/imports')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @RequirePermission('media', 'create')
  @CheckPolicies([AuthorizationActions.Create, Sections.MEDIA], [AuthorizationActions.Create, Sections.STORAGE])
  @ApiOkResponse({ type: DriveUploadProgressDto })
  beginImport(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: BeginDriveImportDto) {
    return this.uploads.beginImport(org.id, user.id, body);
  }

  @Put('/imports/:commandId/advance')
  @Throttle({ default: { limit: 256, ttl: 60_000 } })
  @RequirePermission('media', 'create')
  @CheckPolicies([AuthorizationActions.Create, Sections.MEDIA], [AuthorizationActions.Create, Sections.STORAGE])
  @ApiOkResponse({ type: DriveUploadProgressDto })
  advanceImport(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('commandId', new ParseUUIDPipe({ version: '4' })) uploadId: string,
  ) {
    return this.uploads.advanceImport({ organizationId: org.id, actorId: user.id, uploadId });
  }

  @Put('/:commandId/reconcile')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @RequirePermission('media', 'create')
  @CheckPolicies([AuthorizationActions.Create, Sections.MEDIA], [AuthorizationActions.Create, Sections.STORAGE])
  @ApiOkResponse({ type: DriveUploadProgressDto })
  reconcile(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('commandId', new ParseUUIDPipe({ version: '4' })) uploadId: string,
  ) {
    return this.uploads.reconcile({ organizationId: org.id, actorId: user.id, uploadId });
  }

  @Put('/:commandId/chunk')
  @Throttle({ default: { limit: 256, ttl: 60_000 } })
  @RequirePermission('media', 'create')
  @CheckPolicies([AuthorizationActions.Create, Sections.MEDIA], [AuthorizationActions.Create, Sections.STORAGE])
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary', description: 'Up to 4 MiB per request. A non-final chunk uses 256 KiB alignment.' } })
  @ApiOkResponse({ type: DriveUploadProgressDto })
  chunk(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('commandId', new ParseUUIDPipe({ version: '4' })) uploadId: string,
    @Query('offset', ParseIntPipe) offset: number,
    @Req() request: Request,
  ) {
    return this.uploads.uploadChunk({ organizationId: org.id, actorId: user.id, uploadId }, offset, request);
  }

  @Get('/originals/:id')
  @RequirePermission('media', 'read')
  @CheckPolicies([AuthorizationActions.Read, Sections.MEDIA])
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  async original(@GetOrgFromRequest() org: Organization, @Param('id', ParseUUIDPipe) id: string) {
    const { stream, asset } = await this.drafts.downloadManagedOriginal(org.id, id);
    return new StreamableFile(stream, {
      type: asset.mime,
      length: asset.size,
      disposition: "inline; filename*=UTF-8''" + encodeURIComponent(Buffer.from(asset.name).toString())
        .replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase()),
    });
  }
}
