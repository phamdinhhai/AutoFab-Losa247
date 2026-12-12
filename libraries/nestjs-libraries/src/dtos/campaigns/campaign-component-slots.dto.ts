import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEnum, IsISO8601, IsInt, IsOptional,
  IsObject, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { CampaignComponentAssignment, CampaignComponentRole, ContentDraftReviewStatus } from '@prisma/client';

export const MAX_CAMPAIGN_COMPONENT_SLOTS = 11;

export class CreateCampaignPlannedItemDto {
  @Transform(({ value }) => typeof value === 'string' ? value.toLowerCase() : value)
  @IsUUID('4')
  commandId!: string;

  @IsString()
  @MaxLength(160)
  title!: string;
}

class CampaignComponentSlotInputDto {
  @Transform(({ value }) => typeof value === 'string' ? value.toLowerCase() : value)
  @IsUUID('4')
  id!: string;

  @ApiProperty({ enum: CampaignComponentRole })
  @IsEnum(CampaignComponentRole)
  role!: CampaignComponentRole;

  @IsBoolean()
  required!: boolean;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/)
  dueAt?: string | null;

  @ApiProperty({ enum: CampaignComponentAssignment, description: 'USER_VIDEO requires HUMAN.' })
  @IsEnum(CampaignComponentAssignment)
  assignment!: CampaignComponentAssignment;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Optional active workspace member for HUMAN assignments.' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  assigneeUserId?: string | null;
}

export class SetCampaignComponentSlotsDto {
  @IsInt()
  @Min(1)
  @Max(2147483646)
  expectedRevision!: number;

  @ApiProperty({ type: [CampaignComponentSlotInputDto], maxItems: MAX_CAMPAIGN_COMPONENT_SLOTS })
  @IsArray()
  @ArrayMaxSize(MAX_CAMPAIGN_COMPONENT_SLOTS)
  @ArrayUnique((slot: CampaignComponentSlotInputDto | null) => slot?.id)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CampaignComponentSlotInputDto)
  slots!: CampaignComponentSlotInputDto[];
}

class SelectedCampaignComponentReviewDto {
  @ApiProperty({ enum: ContentDraftReviewStatus })
  status!: ContentDraftReviewStatus;

  revision!: number;
}

class CampaignComponentSlotDto {
  id!: string;

  @ApiProperty({ enum: CampaignComponentRole })
  role!: CampaignComponentRole;

  required!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dueAt!: Date | null;

  @ApiProperty({ enum: CampaignComponentAssignment })
  assignment!: CampaignComponentAssignment;

  @ApiProperty({ type: String, nullable: true })
  assigneeUserId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  selectedReviewId!: string | null;

  @ApiProperty({ type: SelectedCampaignComponentReviewDto, nullable: true })
  selectedReview!: SelectedCampaignComponentReviewDto | null;
}

export class CampaignPlannedItemDto {
  @ApiProperty({ type: String, nullable: true })
  draftId!: string | null;

  plannedItemId!: string;
  title!: string;
  revision!: number;

  @ApiProperty({ enum: ['FACEBOOK'] })
  target!: 'FACEBOOK';
}

export class CampaignComponentPlanDto extends CampaignPlannedItemDto {
  @ApiProperty({ type: [CampaignComponentSlotDto] })
  slots!: CampaignComponentSlotDto[];
}

export class CampaignPlannedItemsPageDto {
  @ApiProperty({ type: [CampaignComponentPlanDto] })
  items!: CampaignComponentPlanDto[];

  hasMore!: boolean;
}
