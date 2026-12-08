import { IsBoolean, IsOptional } from 'class-validator';

export class ApprovalPolicyDto {
  @IsBoolean()
  requirePostApproval: boolean;

  @IsOptional()
  @IsBoolean()
  allowSelfApproval?: boolean;
}
