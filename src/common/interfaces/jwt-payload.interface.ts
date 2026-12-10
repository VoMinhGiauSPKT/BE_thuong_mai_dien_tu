import type { Request } from 'express';
import type { UserRole } from '../../users/user.entity.js';

export interface JwtPayload {
  sub: number;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}
