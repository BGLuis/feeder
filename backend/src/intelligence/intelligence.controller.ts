import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { IntelligenceService } from './intelligence.service';

interface AuthenticatedRequest {
  user: { id: string };
}

@UseGuards(JwtAuthGuard)
@Controller('intelligence')
export class IntelligenceController {
  constructor(private readonly intelligenceService: IntelligenceService) {}

  @Get('trending')
  async getTrending() {
    return this.intelligenceService.getTrending();
  }

  @Get('clusters/:clusterId')
  async getCluster(
    @Request() req: AuthenticatedRequest,
    @Param('clusterId', ParseUUIDPipe) clusterId: string,
  ) {
    return this.intelligenceService.getCluster(req.user.id, clusterId);
  }

  @Get('model-status')
  async getModelStatus(@Request() req: AuthenticatedRequest) {
    return this.intelligenceService.getModelStatus(req.user.id);
  }

  @Post('model-reset')
  async resetModel(@Request() req: AuthenticatedRequest) {
    return this.intelligenceService.resetModel(req.user.id);
  }
}
