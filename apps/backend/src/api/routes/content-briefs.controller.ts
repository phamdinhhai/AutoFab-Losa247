import { Body, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { Organization, User } from '@prisma/client';
import { ContentBriefService } from '@postmill-ai/nestjs-libraries/database/prisma/content-briefs/content-brief.service';
import { DRAFT_COMMAND_ID } from '@postmill-ai/nestjs-libraries/database/prisma/content-drafts/content-draft-material';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';
import { OrgRbacGuard } from '@postmill-ai/backend/services/auth/rbac/org-rbac.guard';

class BriefCommandDto {
  @Matches(DRAFT_COMMAND_ID)
  commandId!: string;
}

class StartBriefDraftDto extends BriefCommandDto {
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  plannedItemId?: string;
}
class CreateBriefDto extends BriefCommandDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsString()
  @MaxLength(4096)
  objective!: string;

  @IsString()
  @MaxLength(8192)
  instructions!: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  brandId?: string | null;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  campaignId?: string | null;

  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/, { each: true })
  itemIds!: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/, { each: true })
  reviewIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  performanceNotes?: string;
}

@ApiExcludeController()
@Controller('/content-briefs')
@UseGuards(OrgRbacGuard)
export class ContentBriefsController {
  constructor(private readonly briefs: ContentBriefService) {}

  @Get('/')
  @RequirePermission('posts', 'read')
  list(@GetOrgFromRequest() org: Organization, @Query('page', new DefaultValuePipe(0), ParseIntPipe) page: number) {
    return this.briefs.list(org.id, page);
  }

  @Get('/:id')
  @RequirePermission('posts', 'read')
  read(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this.briefs.read(org.id, id);
  }

  @Post('/')
  @RequirePermission('posts', 'create')
  create(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: CreateBriefDto) {
    return this.briefs.create(org.id, user.id, body);
  }

  @Post('/:id/draft')
  @RequirePermission('posts', 'create')
  createDraft(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Param('id') id: string, @Body() body: StartBriefDraftDto) {
    return this.briefs.createDraft(org.id, user.id, id, body.commandId, body.plannedItemId);
  }
}
