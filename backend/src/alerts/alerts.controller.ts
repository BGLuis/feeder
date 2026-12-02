import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AlertsService } from './alerts.service';
import {
  CreateAlertRuleDto,
  TestAlertRuleDto,
  UpdateAlertRuleDto,
} from './dto/alerts.dto';

@UseGuards(JwtAuthGuard)
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get()
  async findAll(@Request() req: any) {
    return this.alertsService.findAll(req.user.id);
  }

  @Post('test')
  async testRule(@Request() req: any, @Body() body: TestAlertRuleDto) {
    return this.alertsService.testRule(req.user.id, body);
  }

  @Post()
  async create(@Request() req: any, @Body() body: CreateAlertRuleDto) {
    return this.alertsService.create(req.user.id, body);
  }

  @Patch(':id')
  async update(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAlertRuleDto,
  ) {
    return this.alertsService.update(req.user.id, id, body);
  }

  @Delete(':id')
  async remove(@Request() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.alertsService.remove(req.user.id, id);
  }
}
