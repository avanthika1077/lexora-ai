import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getStore, isAdminMobile } from './store.js';

// Secret read from env with an in-memory CSPRNG fallback for preview environments
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function hashPin(pin: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPin(pin: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(pin, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export interface SessionPayload {
  uid: string;
  mobileNumber: string;
  fullName: string;
  isAdmin: boolean;
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: SessionPayload;
}

export function signSessionToken(user: {
  uid: string;
  mobileNumber: string;
  fullName: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    uid: user.uid,
    mobileNumber: user.mobileNumber,
    fullName: user.fullName,
    isAdmin: isAdminMobile(user.mobileNumber),
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest();
  return `${headerB64}.${payloadB64}.${base64UrlEncode(signature)}`;
}

export function verifySessionToken(token: string): SessionPayload {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed session token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest();
  const actualSig = base64UrlDecode(sigB64);

  if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
    throw new Error('Invalid session signature');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8')) as SessionPayload;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.uid || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Session expired. Please sign in again.');
  }

  // Confirm user still exists in store
  const store = getStore();
  const stored = store.users[payload.uid];
  if (!stored) {
    throw new Error('Account not found. Please sign in again.');
  }

  return {
    uid: stored.uid,
    mobileNumber: stored.mobileNumber,
    fullName: stored.fullName,
    isAdmin: isAdminMobile(stored.mobileNumber),
    iat: payload.iat,
    exp: payload.exp,
  };
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in with your mobile number to continue.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing session token.' });
    return;
  }
  try {
    req.authUser = verifySessionToken(token);
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid session token';
    res.status(401).json({ error: message });
  }
}
