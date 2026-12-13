import { Body, Controller, Delete, Get, Header, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';
import type { Organization, User } from '@prisma/client';
import { DriveStorageConnectionService } from '@postmill-ai/nestjs-libraries/database/prisma/storage/drive-storage-connection.service';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';
import { OrgRbacGuard } from '@postmill-ai/backend/services/auth/rbac/org-rbac.guard';

class DriveOAuthCompletionDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  state!: string;

  @IsString()
  @Length(1, 4096)
  code!: string;
}

class DriveSelectRootDto {
  @Matches(/^[A-Za-z0-9_-]{1,256}$/)
  rootId!: string;
}

@ApiExcludeController()
@Controller('/settings/storage/drive')
@UseGuards(OrgRbacGuard)
export class DriveStorageConnectionController {
  constructor(private readonly drive: DriveStorageConnectionService) {}

  @Get('connection')
  @RequirePermission('media', 'read')
  status(@GetOrgFromRequest() org: Organization) {
    return this.drive.status(org.id);
  }

  @Post('oauth/start')
  @RequirePermission('storage-config', 'manage')
  start(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return this.drive.start(org.id, user.id);
  }

  @Post('oauth/complete')
  @RequirePermission('storage-config', 'manage')
  complete(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: DriveOAuthCompletionDto,
  ) {
    return this.drive.complete(org.id, user.id, body.state, body.code);
  }

  @Post('root/prepare')
  @RequirePermission('storage-config', 'manage')
  prepareRoot(@GetOrgFromRequest() org: Organization) {
    return this.drive.prepareRoot(org.id);
  }

  @Post('root/select')
  @RequirePermission('storage-config', 'manage')
  selectRoot(@GetOrgFromRequest() org: Organization, @Body() body: DriveSelectRootDto) {
    return this.drive.selectRoot(org.id, body.rootId);
  }

  @Post('folders/initialize')
  @RequirePermission('storage-config', 'manage')
  initializeManagedFolders(@GetOrgFromRequest() org: Organization) {
    return this.drive.initializeManagedFolders(org.id);
  }

  @Delete('connection')
  @RequirePermission('storage-config', 'manage')
  disconnect(@GetOrgFromRequest() org: Organization) {
    return this.drive.disconnect(org.id);
  }

  @Get('picker/config')
  @Header('Cache-Control', 'private, no-store')
  @RequirePermission('media', 'create')
  pickerConfig(@GetOrgFromRequest() org: Organization) {
    return this.drive.pickerConfig(org.id);
  }
}
