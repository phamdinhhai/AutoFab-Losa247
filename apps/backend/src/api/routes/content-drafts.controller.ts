import { Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { Organization, User } from '@prisma/client';
import { ContentDraftService } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft.service';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { OrgRbacGuard } from '@postmill-ai/backend/services/auth/rbac/org-rbac.guard';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';

class DraftTextDto {
  @IsString()
  @MaxLength(65536)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  brandId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  campaignId?: string | null;
}

class CreateContentDraftDto extends DraftTextDto {
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/)
  commandId!: string;
}

class SaveContentDraftDto extends DraftTextDto {
  @IsInt()
  @Min(1)
  revision!: number;
}

// Studio's cookie-authenticated editor contract is private to the web app.
@ApiExcludeController()
@Controller('/content-drafts')
@UseGuards(OrgRbacGuard)
export class ContentDraftsController {
  constructor(private readonly drafts: ContentDraftService) {}

  @Get('/')
  @RequirePermission('posts', 'read')
  list(
    @GetOrgFromRequest() org: Organization,
    @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number,
  ) {
    return this.drafts.list(org.id, page);
  }

  @Get('/:id')
  @RequirePermission('posts', 'read')
  read(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this.drafts.read(org.id, id);
  }

  @Post('/')
  @RequirePermission('posts', 'create')
  create(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() { commandId, ...draft }: CreateContentDraftDto,
  ) {
    return this.drafts.create(org.id, user.id, commandId, draft);
  }

  @Put('/:id')
  @RequirePermission('posts', 'update')
  save(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() { revision, ...draft }: SaveContentDraftDto,
  ) {
    return this.drafts.save(org.id, id, revision, draft);
  }
}
