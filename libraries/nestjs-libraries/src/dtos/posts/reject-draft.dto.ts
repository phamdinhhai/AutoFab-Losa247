import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RejectDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
