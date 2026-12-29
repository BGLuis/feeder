import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Body,
  UseGuards,
  Request,
  Patch,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { Public } from './public.decorator';
import {
  ChangePasswordDto,
  DeleteAccountDto,
  LoginDto,
  PasskeyOptionsDto,
  PasskeyRegistrationVerifyDto,
  PasskeyVerifyDto,
  RegisterDto,
  UpdateProfileDto,
} from './dto/auth.dto';

const AUTH_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('register')
  async register(@Body() body: RegisterDto) {
    return this.authService.register(body.email, body.password);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  async login(@Body() body: LoginDto) {
    return this.authService.login(body.email, body.password);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('passkey/options')
  async generatePasskeyOptions(@Body() body: PasskeyOptionsDto) {
    return this.authService.generatePasskeyOptions(body.email);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('passkey/verify')
  async verifyPasskey(@Body() body: PasskeyVerifyDto) {
    return this.authService.verifyPasskey(body.email, body.clientResponse);
  }

  @Throttle(AUTH_THROTTLE)
  @Post('passkey/register/options')
  async generatePasskeyRegistrationOptions(
    @Request() req: { user: { id: string } },
  ) {
    return this.authService.generatePasskeyRegistrationOptions(req.user.id);
  }

  @Throttle(AUTH_THROTTLE)
  @Post('passkey/register/verify')
  async verifyPasskeyRegistration(
    @Request() req: { user: { id: string } },
    @Body() body: PasskeyRegistrationVerifyDto,
  ) {
    return this.authService.verifyPasskeyRegistration(
      req.user.id,
      body.clientResponse,
    );
  }

  @Get('passkeys')
  async listPasskeys(@Request() req: { user: { id: string } }) {
    return this.authService.listPasskeys(req.user.id);
  }

  @Delete('passkeys/:id')
  async deletePasskey(
    @Request() req: { user: { id: string } },
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.authService.deletePasskey(req.user.id, id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('profile')
  async updateProfile(
    @Request() req: { user: { id: string } },
    @Body() body: UpdateProfileDto,
  ) {
    return this.authService.updateProfile(req.user.id, body.name, body.email);
  }

  @Get('me')
  async getProfile(@Request() req: { user: { id: string } }) {
    return this.authService.getProfile(req.user.id);
  }

  @Throttle(AUTH_THROTTLE)
  @Post('password')
  async changePassword(
    @Request() req: { user: { id: string } },
    @Body() body: ChangePasswordDto,
  ) {
    return this.authService.changePassword(
      req.user.id,
      body.current,
      body.next,
    );
  }

  @Throttle(AUTH_THROTTLE)
  @Delete('me')
  async deleteAccount(
    @Request() req: { user: { id: string } },
    @Body() body: DeleteAccountDto,
  ) {
    return this.authService.deleteAccount(req.user.id, body);
  }
}
