import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@postmill-ai/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { OrgRbacGuard } from '@postmill-ai/backend/services/auth/rbac/org-rbac.guard';
import { RequirePermission } from '@postmill-ai/backend/services/auth/rbac/require-permission.decorator';
import { GroupDistributionService } from '@postmill-ai/nestjs-libraries/database/prisma/group-distribution/group-distribution.service';
import {
  AssignPostGroupsDto,
  CreateGroupTargetDto,
  UpdateGroupDistributionStatusDto,
  UpdateGroupTargetDto,
} from '@postmill-ai/nestjs-libraries/dtos/group-distribution/group-distribution.dto';

@ApiTags('Group Distribution')
@Controller('/group-distribution')
@UseGuards(OrgRbacGuard)
export class GroupDistributionController {
  constructor(private _service: GroupDistributionService) {}

  @Get('/targets')
  @RequirePermission('posts', 'read')
  listTargets(@GetOrgFromRequest() org: Organization) {
    return this._service.listTargets(org.id);
  }

  @Post('/targets')
  @RequirePermission('posts', 'create')
  createTarget(
    @GetOrgFromRequest() org: Organization,
    @Body() body: CreateGroupTargetDto,
  ) {
    return this._service.createTarget(org.id, body);
  }

  @Put('/targets/:id')
  @RequirePermission('posts', 'update')
  updateTarget(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
    @Body() body: UpdateGroupTargetDto,
  ) {
    return this._service.updateTarget(org.id, id, body);
  }

  @Delete('/targets/:id')
  @RequirePermission('posts', 'delete')
  deleteTarget(
    @GetOrgFromRequest() org: Organization,
    @Param('id') id: string,
  ) {
    return this._service.deleteTarget(org.id, id);
  }

  @Get('/queue')
  @RequirePermission('posts', 'read')
  listQueue(
    @GetOrgFromRequest() org: Organization,
    @Query('postId') postId?: string,
    @Query('status') status?: string,
  ) {
    return this._service.listDistributions(org.id, postId, status);
  }

  @Post('/assign')
  @RequirePermission('posts', 'update')
  assignPostToGroups(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: AssignPostGroupsDto,
  ) {
    return this._service.assignPostToGroups(org.id, body, user.id);
  }

  @Put('/queue/:id')
  @RequirePermission('posts', 'update')
  updateStatus(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() body: UpdateGroupDistributionStatusDto,
  ) {
    return this._service.updateDistributionStatus(org.id, id, body, user.id);
  }
}
