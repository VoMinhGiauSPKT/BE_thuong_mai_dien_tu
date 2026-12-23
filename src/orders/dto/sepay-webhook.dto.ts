import { IsNumber, IsOptional, IsString } from 'class-validator';

export class SepayWebhookDto {
  @IsOptional()
  @IsNumber()
  id?: number;

  @IsOptional()
  @IsString()
  gateway?: string;

  @IsOptional()
  @IsString()
  transactionDate?: string;

  @IsOptional()
  @IsString()
  accountNumber?: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsString()
  transferType?: string;

  @IsOptional()
  @IsNumber()
  transferAmount?: number;

  @IsOptional()
  @IsString()
  referenceCode?: string;
}
