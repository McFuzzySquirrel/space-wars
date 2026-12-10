import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);

export function validPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= 12 && password.length <= 256;
}

export function parseVerifier(text: string): { salt: string; hash: Buffer } {
  if (!/^scrypt:[a-f0-9]{32}:[a-f0-9]{64}$/.test(text)) {
    throw new Error('Invalid host password verifier. Run setup again with a new secret name.');
  }
  const [, salt, hash] = text.split(':');
  return { salt, hash: Buffer.from(hash, 'hex') };
}

export async function createVerifier(password: string): Promise<string> {
  if (!validPassword(password)) throw new Error('Choose a host password between 12 and 256 characters.');
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, 32) as Buffer;
  return `scrypt:${salt}:${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, verifier: ReturnType<typeof parseVerifier>): Promise<boolean> {
  const hash = await derive(password, verifier.salt, 32) as Buffer;
  return timingSafeEqual(hash, verifier.hash);
}
