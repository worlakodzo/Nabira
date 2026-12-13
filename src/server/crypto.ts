// AES-256-GCM for OAuth tokens at rest, and HMAC for signed OAuth state.
// Key: NABIRA_ENCRYPTION_KEY (32 random bytes, base64). Never logged.

import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function key(): Buffer {
  const raw = process.env.NABIRA_ENCRYPTION_KEY;
  if (!raw) throw new Error("NABIRA_ENCRYPTION_KEY is not set");
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("NABIRA_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return k;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decrypt(token: string): string {
  const [v, iv, tag, body] = token.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Unknown ciphertext format");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}

/** A tamper-proof, expiring value (OAuth `state`). */
export function sign(payload: Record<string, unknown>, ttlSeconds: number): string {
  const data = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString("base64url");
  const mac = createHmac("sha256", key()).update(data).digest("base64url");
  return `${data}.${mac}`;
}

export function verify<T extends Record<string, unknown>>(value: string): T | null {
  const [data, mac] = value.split(".");
  if (!data || !mac) return null;
  const expected = createHmac("sha256", key()).update(data).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as T & { exp: number };
  return payload.exp >= Math.floor(Date.now() / 1000) ? payload : null;
}
