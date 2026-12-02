import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsSafeUrl } from '../../common/net/ssrf-guard';
import type { WatchlistMode } from '../entities/page-monitor.entity';

export class CreateMonitorDto {
  @IsOptional()
  @IsString()
  @MaxLength(36)
  articleId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  title?: string;

  @IsSafeUrl()
  @MaxLength(2048)
  url: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  cssSelector?: string | null;

  @IsOptional()
  @IsIn(['TEXT', 'NUMBER'])
  mode?: WatchlistMode;

  @IsOptional()
  @IsBoolean()
  useBrowser?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(43_200)
  checkIntervalMinutes?: number;
}
