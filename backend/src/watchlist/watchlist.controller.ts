import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateMonitorDto } from './dto/watchlist.dto';
import { WatchlistService } from './watchlist.service';

@UseGuards(JwtAuthGuard)
@Controller('watchlist')
export class WatchlistController {
  constructor(private readonly watchlistService: WatchlistService) {}

  @Get()
  async findAll(
    @Request() req: any,
    @Query('filter') filter?: 'all' | 'changed' | 'unchanged',
  ) {
    return this.watchlistService.findAll(req.user.id, filter);
  }

  @Post()
  async create(@Request() req: any, @Body() body: CreateMonitorDto) {
    return this.watchlistService.create(req.user.id, body);
  }

  @Delete(':id')
  async remove(@Request() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.watchlistService.remove(req.user.id, id);
  }

  @Post(':id/check')
  async checkNow(@Request() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.watchlistService.checkMonitorById(req.user.id, id);
  }

  @Get(':id/diff')
  async getDiff(@Request() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.watchlistService.getDiff(req.user.id, id);
  }

  @Post(':id/mark-seen')
  async markSeen(@Request() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.watchlistService.markSeen(req.user.id, id);
  }
}
