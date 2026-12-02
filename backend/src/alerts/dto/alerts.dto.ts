import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import type {
  AlertConditionField,
  AlertConditionOperator,
  AlertMatchMode,
  AlertScopeType,
} from '../rule-evaluator';

export class AlertConditionDto {
  @IsIn(['title', 'content', 'url', 'diff_text', 'diff_number'])
  field: AlertConditionField;

  @IsIn([
    'contains',
    'not_contains',
    'equals',
    'regex',
    'not_regex',
    'gt',
    'lt',
  ])
  operator: AlertConditionOperator;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  value: string;
}

export class CreateAlertRuleDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(['ALL', 'CUSTOM_FEED', 'TAG', 'SOURCE', 'WATCHLIST'])
  scopeType?: AlertScopeType;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  scopeValue?: string | null;

  @IsOptional()
  @IsIn(['ALL', 'ANY'])
  matchMode?: AlertMatchMode;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AlertConditionDto)
  conditions: AlertConditionDto[];

  @IsOptional()
  @IsBoolean()
  notifyInApp?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  webhookIds?: string[];
}

export class UpdateAlertRuleDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(['ALL', 'CUSTOM_FEED', 'TAG', 'SOURCE', 'WATCHLIST'])
  scopeType?: AlertScopeType;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  scopeValue?: string | null;

  @IsOptional()
  @IsIn(['ALL', 'ANY'])
  matchMode?: AlertMatchMode;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AlertConditionDto)
  conditions?: AlertConditionDto[];

  @IsOptional()
  @IsBoolean()
  notifyInApp?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  webhookIds?: string[] | null;
}

export class TestAlertRuleDto {
  @IsOptional()
  @IsIn(['ALL', 'CUSTOM_FEED', 'TAG', 'SOURCE', 'WATCHLIST'])
  scopeType?: AlertScopeType;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  scopeValue?: string | null;

  @IsOptional()
  @IsIn(['ALL', 'ANY'])
  matchMode?: AlertMatchMode;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AlertConditionDto)
  conditions: AlertConditionDto[];
}
