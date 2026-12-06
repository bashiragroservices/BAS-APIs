export type UserRole = 'Owner';

export interface AuthUserDto {
  id: string;
  name: string;
  identity: string;
  role: UserRole;
  avatarUrl: string | null;
  branchName: string;
}

export interface StoredUser extends AuthUserDto {
  passwordHash: string;
  isActive: boolean;
  lastLoginAt: Date | null;
}

export interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  replacedBySessionId: string | null;
  isRevoked: boolean;
  revokedReason: string | null;
  revokedAt: Date | null;
  lastActivityAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  role: UserRole;
  type: 'access';
}

export interface AuthenticatedContext {
  userId: string;
  sessionId: string;
  role: UserRole;
  user: AuthUserDto;
}

export interface AuthSessionResult {
  user: AuthUserDto;
  accessToken: string;
  accessTokenMaxAgeMs: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export interface ClientMetadata {
  ipAddress: string | null;
  userAgent: string | null;
}
