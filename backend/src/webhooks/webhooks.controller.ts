import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { WebhooksService } from './webhooks.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateWebhookDto, UpdateWebhookDto } from './dto/webhooks.dto';

// Each test makes the server send up to three requests to a user-chosen URL.
const TEST_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

@UseGuards(JwtAuthGuard)
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Post()
  async createWebhook(@Request() req: any, @Body() body: CreateWebhookDto) {
    return this.webhooksService.create(req.user.id, body);
  }

  @Get()
  async getWebhooks(@Request() req: any) {
    return this.webhooksService.findAll(req.user.id);
  }

  @Throttle(TEST_THROTTLE)
  @HttpCode(HttpStatus.ACCEPTED)
  @Post(':id/test')
  async testWebhook(@Request() req: any, @Param('id') id: string) {
    return this.webhooksService.sendTest(req.user.id, id);
  }

  @Get(':id/deliveries')
  async getDeliveries(@Request() req: any, @Param('id') id: string) {
    return this.webhooksService.findDeliveries(req.user.id, id);
  }

  @Put(':id')
  async updateWebhook(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: UpdateWebhookDto,
  ) {
    return this.webhooksService.update(req.user.id, id, body);
  }

  @Delete(':id')
  async deleteWebhook(@Request() req: any, @Param('id') id: string) {
    return this.webhooksService.remove(req.user.id, id);
  }
}
