import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV recommended for AES-GCM
const AUTH_TAG_LENGTH = 16; // 128-bit authentication tag

/**
 * Derives a deterministic 32-byte (256-bit) encryption key from a secret string using SHA-256.
 */
function deriveKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypts an arbitrary object using AES-256-GCM authenticated encryption.
 * Output: Base64URL-encoded binary of [IV (12 bytes) + AuthTag (16 bytes) + Ciphertext].
 */
export function encryptPayload<T>(data: T, secret: string): string {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

  const plaintext = JSON.stringify(data);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const packed = Buffer.concat([iv, authTag, ciphertext]);
  return packed.toString('base64url');
}

/**
 * Decrypts and verifies an AES-256-GCM encrypted payload string.
 * Throws an error if payload is corrupted, tampered with, or key is incorrect.
 */
export function decryptPayload<T>(encryptedString: string, secret: string): T {
  const key = deriveKey(secret);
  const packed = Buffer.from(encryptedString, 'base64url');

  if (packed.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Encrypted payload is malformed or invalid');
  }

  const iv = packed.subarray(0, IV_LENGTH);
  const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = packed.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

