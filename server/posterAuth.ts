import crypto from 'crypto';
import { Request } from 'express';

const POSTER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function getSessionSecret(): string {
  return process.env.POSTER_SESSION_SECRET || 'vtu-lost-found-poster-session-secret-2026';
}

export interface PosterSessionPayload {
  itemId: string;
  posterName: string;
  role: 'poster';
  exp: number;
}

/**
 * Generate a readable 6-character passcode for report management.
 */
export function generatePosterPasscode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

/**
 * Hash a poster passcode using a random per-item salt and scrypt.
 */
export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode.trim(), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verify a candidate passcode against a stored scrypt hash.
 */
export function verifyPasscode(candidate: string, storedHash?: string): boolean {
  if (!candidate || !storedHash) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derivedBuf = crypto.scryptSync(candidate.trim(), salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

/**
 * Issue a signed per-item token allowing the report poster to review claims
 * and confirm handovers for their own found-item listing.
 */
export function createPosterToken(
  itemId: string,
  posterName: string
): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + POSTER_SESSION_TTL_MS;
  const payload: PosterSessionPayload = {
    itemId,
    posterName: posterName.trim(),
    role: 'poster',
    exp: expiresAt
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt
  };
}

/**
 * Verify a poster token and ensure it belongs to the expected itemId.
 */
export function verifyPosterToken(
  token: string | null | undefined,
  expectedItemId?: string
): PosterSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as PosterSessionPayload;

    if (
      !parsed ||
      parsed.role !== 'poster' ||
      !parsed.itemId ||
      !parsed.posterName ||
      Date.now() > parsed.exp
    ) {
      return null;
    }

    if (expectedItemId && parsed.itemId !== expectedItemId) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice('Bearer '.length).trim();
}
