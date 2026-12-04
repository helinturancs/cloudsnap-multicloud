import type { Request, Response, NextFunction } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { AuthenticatedUser } from '../types.js';

export type TokenVerifier = (token: string) => Promise<AuthenticatedUser>;

/**
 * Creates a Microsoft Entra ID JWT verifier using the tenant's v2.0 JWKS endpoint.
 * Accepts both api://<clientId> and <clientId> audiences as issued by Entra ID.
 */
export function createEntraTokenVerifier(
  tenantId: string,
  clientId: string
): TokenVerifier {
  const jwksUrl = new URL(
    `https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`
  );
  const jwks = createRemoteJWKSet(jwksUrl);

  const validIssuers = [
    `https://login.microsoftonline.com/${tenantId}/v2.0`,
    `https://sts.windows.net/${tenantId}/`,
  ];
  const validAudiences = [`api://${clientId}`, clientId];

  return async (token: string): Promise<AuthenticatedUser> => {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: validIssuers,
      audience: validAudiences,
    });

    const userId =
      (typeof payload.oid === 'string' && payload.oid) ||
      (typeof payload.sub === 'string' && payload.sub);

    if (!userId) {
      throw new Error('Token missing subject/oid claim');
    }

    const name =
      (typeof payload.name === 'string' && payload.name) ||
      (typeof payload.preferred_username === 'string' &&
        payload.preferred_username) ||
      'Entra User';

    const email =
      (typeof payload.preferred_username === 'string' &&
        payload.preferred_username) ||
      (typeof payload.email === 'string' && payload.email) ||
      undefined;

    return { userId, name, email };
  };
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function requireEntraAuth(verifyToken: TokenVerifier) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer authorization token' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Empty Bearer authorization token' });
      return;
    }

    try {
      req.user = await verifyToken(token);
      next();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Invalid authentication token';
      res.status(401).json({ error: 'Unauthorized', detail: message });
    }
  };
}
