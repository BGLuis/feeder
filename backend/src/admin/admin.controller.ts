import { Controller, Delete, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { UserRole } from '../auth/entities/user.entity';
import { AdminService } from './admin.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('overview')
  async getOverview() {
    return this.adminService.getOverview();
  }

  @Get('sources/failing')
  async getFailingSources() {
    return this.adminService.getFailingSources();
  }

  @Post('fetch-all')
  async fetchAll() {
    return this.adminService.fetchAllActiveSources();
  }

  @Delete('dormant-sources')
  async pruneDormantSources() {
    return this.adminService.pruneDormantSources();
  }
}
