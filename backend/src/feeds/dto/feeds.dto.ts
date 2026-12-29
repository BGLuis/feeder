import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxDate,
  MaxLength,
  Min,
  MinDate,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IsSafeUrl } from '../../common/net/ssrf-guard';
import { DeliveryMode, SourceType } from '../entities/source.entity';
import { ArticleFeedback } from '../entities/user-article-state.entity';
import {
  CustomFeedMatchMode,
  CustomFeedNotifyMode,
  DeliveryOverride,
} from '../entities/custom-feed.entity';

const CONTENT_MAX = 20_000;
// MySQL answers with an error for a DATETIME outside this range.
const MYSQL_MIN_DATE = new Date('1000-01-01T00:00:00Z');
const MYSQL_MAX_DATE = new Date('9999-12-31T23:59:59Z');

export type ArticleViewFilter = 'all' | 'unread' | 'saved' | 'for_you';

function toOptionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return Boolean(value);
}

export class SelectorsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  item?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  link?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  content?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  image?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  imageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string;

  /**
   * Arbitrary JS executed in the scraping browser. Kept as a product feature but
   * sandboxed at runtime (timeout + no injected session). Length-capped here.
   */
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  script?: string;
}

export class ApiConfigDto {
  @IsOptional()
  @IsIn(['GET', 'POST'])
  method?: 'GET' | 'POST';

  @IsOptional()
  headers?: Record<string, string> | string;

  @IsOptional()
  body?: any;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  itemsPath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  idPath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  titlePath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  urlPath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  urlTemplate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  contentPath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  imagePath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  datePath?: string;
}

export class SubscribeDto {
  @IsSafeUrl()
  @MaxLength(2048)
  url: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsEnum(SourceType)
  type?: SourceType;

  @IsOptional()
  @IsEnum(DeliveryMode)
  deliveryMode?: DeliveryMode;

  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;

  @IsOptional()
  @IsBoolean()
  hideFromTimeline?: boolean;

  @IsOptional()
  @IsBoolean()
  filterHasImage?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  filterKeywords?: string[] | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => SelectorsDto)
  selectors?: SelectorsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ApiConfigDto)
  apiConfig?: ApiConfigDto;

  @IsOptional()
  @IsString()
  @MaxLength(200_000)
  authStorageState?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];
}

export class UpdateSubscriptionDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  customName?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[];

  @IsOptional()
  @IsBoolean()
  isPaused?: boolean;

  @IsOptional()
  @IsBoolean()
  hideFromTimeline?: boolean;

  @IsOptional()
  @IsBoolean()
  filterHasImage?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  filterKeywords?: string[] | null;

  @IsOptional()
  @IsSafeUrl()
  @MaxLength(2048)
  url?: string;

  @IsOptional()
  @IsEnum(SourceType)
  type?: SourceType;

  @IsOptional()
  @IsEnum(DeliveryMode)
  deliveryMode?: DeliveryMode;

  @IsOptional()
  @ValidateNested()
  @Type(() => SelectorsDto)
  selectors?: SelectorsDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ApiConfigDto)
  apiConfig?: ApiConfigDto | null;
}

export class TestSourceDto {
  @IsSafeUrl()
  @MaxLength(2048)
  url: string;

  @IsOptional()
  @IsEnum(SourceType)
  type?: SourceType;

  @IsOptional()
  @ValidateNested()
  @Type(() => SelectorsDto)
  selectors?: SelectorsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ApiConfigDto)
  apiConfig?: ApiConfigDto;

  @IsOptional()
  @IsString()
  @MaxLength(200_000)
  authStorageState?: string;
}

export class DiscoverFeedsDto {
  @IsSafeUrl()
  @MaxLength(2048)
  url: string;
}

export class ListArticlesQueryDto {
  @IsOptional()
  @IsIn(['all', 'unread', 'saved', 'for_you'])
  view?: ArticleViewFilter;

  @IsOptional()
  @IsUUID()
  customFeedId?: string;

  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  clustered?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  tag?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}

export class SetArticleReadDto {
  @IsBoolean()
  isRead: boolean;
}

export class SetArticleSavedDto {
  @IsBoolean()
  isSaved: boolean;
}

export class SetArticleFeedbackDto {
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsEnum(ArticleFeedback)
  feedback: ArticleFeedback | null;
}

export class MarkArticlesReadDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  tag?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @Type(() => Date)
  @IsDate()
  @MinDate(MYSQL_MIN_DATE)
  @MaxDate(MYSQL_MAX_DATE)
  before: Date;
}

export class ImportArticleStatesDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID(undefined, { each: true })
  readIds: string[];

  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID(undefined, { each: true })
  savedIds: string[];
}

export class CreateCustomFeedDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  icon?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  subscriptionIds?: string[] | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[] | null;

  @IsOptional()
  @IsEnum(CustomFeedMatchMode)
  matchMode?: CustomFeedMatchMode;

  @IsOptional()
  @IsEnum(DeliveryOverride)
  deliveryOverride?: DeliveryOverride;

  @IsOptional()
  @IsBoolean()
  notifyEnabled?: boolean;

  @IsOptional()
  @IsEnum(CustomFeedNotifyMode)
  notifyMode?: CustomFeedNotifyMode;

  @IsOptional()
  @IsIn(['compact', 'comfortable', 'magazine'])
  defaultDensity?: string;
}

export class UpdateCustomFeedDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  icon?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  subscriptionIds?: string[] | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  tags?: string[] | null;

  @IsOptional()
  @IsEnum(CustomFeedMatchMode)
  matchMode?: CustomFeedMatchMode;

  @IsOptional()
  @IsEnum(DeliveryOverride)
  deliveryOverride?: DeliveryOverride;

  @IsOptional()
  @IsBoolean()
  notifyEnabled?: boolean;

  @IsOptional()
  @IsEnum(CustomFeedNotifyMode)
  notifyMode?: CustomFeedNotifyMode;

  @IsOptional()
  @IsIn(['compact', 'comfortable', 'magazine'])
  defaultDensity?: string;
}

export class ListNotificationsQueryDto {
  @IsOptional()
  @Transform(({ value }) => toOptionalBoolean(value))
  @IsBoolean()
  unreadOnly?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}

export { CONTENT_MAX };
