import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateGroupTargetDto {
  @IsString()
  @MaxLength(200)
  name: string;

  @IsString()
  @MaxLength(2000)
  groupUrl: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  groupId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateGroupTargetDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  groupUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  groupId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class AssignPostGroupsDto {
  @IsString()
  postId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  targetIds: string[];

  @IsOptional()
  @IsBoolean()
  generateGroupCaption?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;
}

export class UpdateGroupDistributionStatusDto {
  @IsIn(['PENDING', 'SHARED', 'SKIPPED'])
  status: 'PENDING' | 'SHARED' | 'SKIPPED';

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  customCaption?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  externalPostUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
