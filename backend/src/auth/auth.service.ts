import {
  Injectable,
  OnModuleDestroy,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import Redis from 'ioredis';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { User } from './entities/user.entity';
import { UserCredential } from './entities/user-credential.entity';
import { DeleteAccountDto } from './dto/auth.dto';
import { Source } from '../feeds/entities/source.entity';
import { Subscription } from '../feeds/entities/subscription.entity';

// Pre-computed bcrypt hash of a random string; used to keep response timing
// roughly constant when the account does not exist / has no password.
const DUMMY_HASH =
  '$2b$12$BTcfTcviFAZIFWiSveYs0eJR0FFoNQQxs5Nw2lmLbX97/xIHgwI8G';

@Injectable()
export class AuthService implements OnModuleDestroy {
  private redisClient: Redis;
  private rpName: string;
  private rpID: string;
  private origin: string;

  constructor(
    @InjectRepository(User) private userRepository: Repository<User>,
    @InjectRepository(UserCredential)
    private credentialRepository: Repository<UserCredential>,
    private jwtService: JwtService,
    private configService: ConfigService,
  ) {
    this.redisClient = new Redis({
      host: this.configService.get<string>('REDIS_HOST', 'localhost'),
      port: this.configService.get<number>('REDIS_PORT', 6379),
      password: this.configService.get<string>('REDIS_PASSWORD') || undefined,
      maxRetriesPerRequest: 3,
      lazyConnect: false,
    });
    this.rpName = this.configService.get<string>('RP_NAME', 'Feeder App');
    this.rpID = this.configService.get<string>('RP_ID', 'localhost');
    this.origin = this.configService.get<string>(
      'ORIGIN',
      'http://localhost:4200',
    );
  }

  async onModuleDestroy() {
    await this.redisClient.quit().catch(() => undefined);
  }

  private normalizeEmail(email: string): string {
    return (email ?? '').trim().toLowerCase();
  }

  private extractChallengeFromClientResponse(
    clientResponse: any,
  ): string | null {
    const encoded = clientResponse?.response?.clientDataJSON;
    if (typeof encoded !== 'string' || !encoded) return null;
    try {
      const decoded = Buffer.from(encoded, 'base64url').toString('utf8');
      const parsed = JSON.parse(decoded);
      return typeof parsed?.challenge === 'string' && parsed.challenge
        ? parsed.challenge
        : null;
    } catch {
      return null;
    }
  }

  async register(email: string, password?: string) {
    email = this.normalizeEmail(email);
    const existing = await this.userRepository.findOne({ where: { email } });
    if (existing) throw new BadRequestException('User already exists');

    const user = new User();
    user.email = email;
    if (password) {
      user.password = await bcrypt.hash(password, 12);
    }
    await this.userRepository.save(user);

    return {
      message: 'User registered successfully',
      access_token: this.jwtService.sign(this.buildPayload(user)),
    };
  }

  async login(email: string, password?: string) {
    email = this.normalizeEmail(email);
    const user = await this.userRepository.findOne({ where: { email } });

    // Always run a bcrypt comparison so timing does not reveal whether the
    // account exists or has a password set.
    const hash = user?.password ?? DUMMY_HASH;
    const passwordMatches = await bcrypt.compare(password ?? '', hash);

    if (!user || !user.password || !password || !passwordMatches) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return {
      access_token: this.jwtService.sign(this.buildPayload(user)),
    };
  }

  async generatePasskeyOptions(email?: string) {
    const normalizedEmail = email?.trim() ? this.normalizeEmail(email) : null;
    const user = normalizedEmail
      ? await this.userRepository.findOne({
          where: { email: normalizedEmail },
          relations: { credentials: true },
        })
      : null;

    const options = await generateAuthenticationOptions({
      rpID: this.rpID,
      allowCredentials:
        user?.credentials?.map((cred) => ({
          id: cred.credentialID,
          ...(cred.transports ? { transports: cred.transports } : {}),
        })) || [],
      userVerification: 'required',
    });

    await this.redisClient.set(
      `webauthn_challenge:${options.challenge}`,
      JSON.stringify({ email: normalizedEmail }),
      'EX',
      300,
    );
    return options;
  }

  async verifyPasskey(email: string | undefined, clientResponse: any) {
    const user = await this.verifyAssertion(email, clientResponse);
    return { access_token: this.jwtService.sign(this.buildPayload(user)) };
  }

  private async verifyAssertion(
    email: string | undefined,
    clientResponse: any,
  ): Promise<User> {
    const claimedChallenge =
      this.extractChallengeFromClientResponse(clientResponse);
    if (!claimedChallenge) {
      throw new BadRequestException('Challenge expired or not found');
    }

    const challengeKey = `webauthn_challenge:${claimedChallenge}`;
    const rawChallengeState = await this.redisClient.get(challengeKey);
    if (!rawChallengeState) {
      throw new BadRequestException('Challenge expired or not found');
    }

    // A challenge is single-use: consume it now, regardless of the outcome,
    // so a failed attempt cannot be replayed within the TTL.
    await this.redisClient.del(challengeKey);

    let challengeEmail: string | null;
    try {
      const parsed = JSON.parse(rawChallengeState);
      challengeEmail = typeof parsed?.email === 'string' ? parsed.email : null;
    } catch {
      throw new BadRequestException('Challenge expired or not found');
    }

    const requestEmail = email?.trim() ? this.normalizeEmail(email) : null;
    if (challengeEmail && requestEmail && challengeEmail !== requestEmail) {
      throw new UnauthorizedException('Verification failed');
    }
    const expectedEmail = challengeEmail ?? requestEmail;

    const credentialId = clientResponse?.id;
    if (typeof credentialId !== 'string' || !credentialId) {
      throw new UnauthorizedException('Credential not found');
    }

    let user: User | null = null;
    let credential: UserCredential | undefined;

    if (expectedEmail) {
      user = await this.userRepository.findOne({
        where: { email: expectedEmail },
        relations: { credentials: true },
      });
      if (!user) throw new UnauthorizedException('User not found');

      credential = user.credentials?.find(
        (c) => c.credentialID === credentialId,
      );
    } else {
      const matched = await this.credentialRepository.findOne({
        where: { credentialID: credentialId },
        relations: { user: true },
      });
      if (matched?.user) {
        credential = matched;
        user = matched.user;
      }
    }

    if (!user || !credential) {
      throw new UnauthorizedException('Credential not found');
    }

    // Only enforce userHandle when the credential was registered with a stable
    // webAuthnUserID, keeping legacy random-handle credentials compatible.
    const encodedUserHandle = clientResponse?.response?.userHandle;
    if (
      credential.webAuthnUserID &&
      typeof encodedUserHandle === 'string' &&
      encodedUserHandle.length > 0
    ) {
      const decodedUserHandle = Buffer.from(
        encodedUserHandle,
        'base64url',
      ).toString('utf8');
      if (decodedUserHandle !== credential.webAuthnUserID) {
        throw new UnauthorizedException('Verification failed');
      }
    }

    const verification = await verifyAuthenticationResponse({
      response: clientResponse,
      expectedChallenge: claimedChallenge,
      expectedOrigin: this.origin,
      expectedRPID: this.rpID,
      requireUserVerification: true,
      credential: {
        id: credential.credentialID,
        publicKey: new Uint8Array(credential.credentialPublicKey),
        counter: credential.counter,
        ...(credential.transports ? { transports: credential.transports } : {}),
      },
    }).catch(() => null);

    if (verification?.verified && verification.authenticationInfo) {
      credential.counter = verification.authenticationInfo.newCounter;
      await this.credentialRepository.save(credential);
      return user;
    }

    throw new UnauthorizedException('Verification failed');
  }

  // Registration is only reachable with a session: the target account comes
  // from the JWT, so nobody can attach a passkey to an account they don't hold.
  async generatePasskeyRegistrationOptions(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: { credentials: true },
    });
    if (!user) throw new UnauthorizedException('User not found');

    const options = await generateRegistrationOptions({
      rpName: this.rpName,
      rpID: this.rpID,
      userID: new Uint8Array(Buffer.from(user.id, 'utf8')),
      userName: user.email,
      attestationType: 'none',
      excludeCredentials: user.credentials?.map((cred) => ({
        id: cred.credentialID,
        ...(cred.transports ? { transports: cred.transports } : {}),
      })),
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
    });

    await this.redisClient.set(
      `webauthn_registration_challenge:${user.id}`,
      options.challenge,
      'EX',
      300,
    );
    return options;
  }

  async verifyPasskeyRegistration(userId: string, clientResponse: any) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');

    const challengeKey = `webauthn_registration_challenge:${user.id}`;
    const expectedChallenge = await this.redisClient.get(challengeKey);
    if (!expectedChallenge)
      throw new BadRequestException('Challenge expired or not found');
    await this.redisClient.del(challengeKey);

    // 400, not 401: the frontend interceptor ends the session on any 401, and a
    // cancelled or invalid authenticator response must not log the user out.
    const verification = await verifyRegistrationResponse({
      response: clientResponse,
      expectedChallenge,
      expectedOrigin: this.origin,
      expectedRPID: this.rpID,
      requireUserVerification: true,
    }).catch(() => null);
    if (!verification?.verified || !verification.registrationInfo) {
      throw new BadRequestException('Passkey verification failed');
    }

    const { credential } = verification.registrationInfo;
    const newCred = new UserCredential();
    newCred.user = user;
    newCred.credentialID = credential.id;
    newCred.credentialPublicKey = Buffer.from(credential.publicKey);
    newCred.counter = credential.counter;
    newCred.transports = credential.transports ?? null;
    newCred.webAuthnUserID = user.id;
    await this.credentialRepository.save(newCred);

    return { verified: true };
  }

  async listPasskeys(userId: string) {
    const credentials = await this.credentialRepository.find({
      where: { user: { id: userId } as any },
      select: { id: true, credentialID: true, transports: true },
      order: { id: 'ASC' },
    });

    return credentials.map((cred) => ({
      id: cred.id,
      credentialID: cred.credentialID,
      transports: Array.isArray(cred.transports) ? cred.transports : [],
    }));
  }

  async deletePasskey(userId: string, credentialRowId: string) {
    const result = await this.credentialRepository.delete({
      id: credentialRowId,
      user: { id: userId } as any,
    });
    if (!result.affected) {
      throw new NotFoundException('Passkey not found');
    }
    return { deleted: true };
  }

  async updateProfile(userId: string, name?: string, email?: string) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new BadRequestException('User not found');

    if (name !== undefined) user.name = name;
    if (email !== undefined) {
      const normalized = this.normalizeEmail(email);
      if (normalized !== user.email) {
        const exists = await this.userRepository.findOne({
          where: { email: normalized },
        });
        if (exists) throw new BadRequestException('Email already in use');
        user.email = normalized;
      }
    }

    // Not save(): from this stale copy it would write an old password hash back,
    // or insert the user again if the account was deleted meanwhile.
    await this.userRepository.update(user.id, {
      name: user.name,
      email: user.email,
    });

    return {
      message: 'Profile updated successfully',
      access_token: this.jwtService.sign(this.buildPayload(user)),
    };
  }

  async getProfile(userId: string) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      hasPassword: Boolean(user.password),
    };
  }

  async changePassword(userId: string, current: string, next: string) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');
    // There is nothing to re-authenticate with here, and a token alone must not
    // be able to set a password.
    if (!user.password) {
      throw new BadRequestException('This account has no password');
    }
    if (!(await bcrypt.compare(current, user.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.userRepository.update(user.id, {
      password: await bcrypt.hash(next, 12),
    });
    return { message: 'Password updated successfully' };
  }

  async deleteAccount(userId: string, proof: DeleteAccountDto) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');

    if (user.password) {
      if (!proof.password) {
        throw new BadRequestException('Password is required');
      }
      if (!(await bcrypt.compare(proof.password, user.password))) {
        throw new UnauthorizedException('Invalid credentials');
      }
    } else {
      if (!proof.clientResponse) {
        throw new BadRequestException('Passkey assertion is required');
      }
      const owner = await this.verifyAssertion(
        user.email,
        proof.clientResponse,
      );
      if (owner.id !== user.id) {
        throw new UnauthorizedException('Verification failed');
      }
    }

    await this.userRepository.manager.transaction(async (manager) => {
      const privateSubscriptions = await manager.find(Subscription, {
        where: { user: { id: user.id }, source: { isPrivate: true } },
        relations: { source: true },
      });
      const sourceIds = privateSubscriptions.map((sub) => sub.source.id);

      // Everything else the user owns goes with the row, by ON DELETE CASCADE.
      await manager.delete(User, user.id);

      if (sourceIds.length === 0) return;
      const stillUsed = await manager.find(Subscription, {
        where: { source: { id: In(sourceIds) } },
        relations: { source: true },
      });
      const usedIds = new Set(stillUsed.map((sub) => sub.source.id));
      const orphanIds = sourceIds.filter((id) => !usedIds.has(id));
      if (orphanIds.length > 0) await manager.delete(Source, orphanIds);
    });

    return { deleted: true };
  }

  private buildPayload(user: User) {
    return {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };
  }
}
