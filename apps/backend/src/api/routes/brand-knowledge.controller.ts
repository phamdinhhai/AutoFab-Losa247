import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { BrandKnowledgeService } from '@postmill-ai/nestjs-libraries/brands/brand-knowledge.service';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';
import { CheckPolicies } from '@postmill-ai/backend/services/auth/permissions/permissions.ability';
import { AuthorizationActions, Sections } from '@postmill-ai/backend/services/auth/permissions/permission.exception.class';

class KnowledgeMaterialDto {
  @IsIn(['fact', 'faq', 'policy', 'offer', 'persona', 'case_study'])
  kind!: string;

  @IsString() @IsNotEmpty() @MaxLength(200)
  title!: string;

  @IsString() @IsNotEmpty() @MaxLength(12000)
  content!: string;

  @IsString() @IsNotEmpty() @MaxLength(2000)
  source!: string;

  @IsIn(['unverified', 'verified', 'disabled'])
  status!: string;

  @IsOptional() @IsDateString()
  validFrom?: string | null;

  @IsOptional() @IsDateString()
  expiresAt?: string | null;
}

export class CreateKnowledgeDto extends KnowledgeMaterialDto {
  @IsUUID()
  commandId!: string;
}

export class UpdateKnowledgeDto extends KnowledgeMaterialDto {
  @IsInt() @Min(1)
  revision!: number;
}

@ApiTags('Brand Knowledge')
@Controller('/brands/:brandId/knowledge')
export class BrandKnowledgeController {
  constructor(private readonly knowledge: BrandKnowledgeService) {}

  @Get()
  @RequirePermission('brands', 'read')
  @CheckPolicies([AuthorizationActions.Read, Sections.BRANDS])
  list(@GetOrgFromRequest() org: Organization, @Param('brandId') brandId: string, @Query('q') query?: string, @Query('offset') offset?: string) {
    return this.knowledge.list(org.id, brandId, query, offset === undefined ? 0 : Number(offset));
  }

  @Get('/context')
  @RequirePermission('brands', 'read')
  @CheckPolicies([AuthorizationActions.Read, Sections.BRANDS])
  context(@GetOrgFromRequest() org: Organization, @Param('brandId') brandId: string) {
    return this.knowledge.getContext(org.id, brandId);
  }

  @Post()
  @RequirePermission('brands', 'update')
  @CheckPolicies([AuthorizationActions.Update, Sections.BRANDS])
  create(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Param('brandId') brandId: string, @Body() body: CreateKnowledgeDto) {
    return this.knowledge.create(org.id, brandId, user.id, body.commandId, body);
  }

  @Put('/:id')
  @RequirePermission('brands', 'update')
  @CheckPolicies([AuthorizationActions.Update, Sections.BRANDS])
  update(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Param('brandId') brandId: string, @Param('id') id: string, @Body() body: UpdateKnowledgeDto) {
    return this.knowledge.update(org.id, brandId, user.id, id, body.revision, body);
  }

  @Get('/:id/history')
  @RequirePermission('brands', 'read')
  @CheckPolicies([AuthorizationActions.Read, Sections.BRANDS])
  history(@GetOrgFromRequest() org: Organization, @Param('brandId') brandId: string, @Param('id') id: string) {
    return this.knowledge.history(org.id, brandId, id);
  }
}
