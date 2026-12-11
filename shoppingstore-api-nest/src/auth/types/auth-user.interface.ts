export interface JwtPayload {
  sub: number;
  account: string;
}

export interface AuthenticatedUser {
  userId: number;
  account: string;
}
