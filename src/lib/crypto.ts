import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes
} from "node:crypto";

function encryptionKey(): Buffer {
  const configured = process.env.CREDENTIALS_ENCRYPTION_KEY;
  if (!configured) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured");
  }

  const key = Buffer.from(configured, "base64");
  if (key.length !== 32) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY must decode to exactly 32 bytes");
  }
  return key;
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();

  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url")
  ].join(".");
}

export function decryptSecret(envelope: string): string {
  const [version, ivText, tagText, ciphertextText] = envelope.split(".");
  if (version !== "v1" || !ivText || !tagText || !ciphertextText) {
    throw new Error("Unsupported or malformed encrypted value");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivText, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, "base64url")),
    decipher.final()
  ]).toString("utf8");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashIdentifier(identifier: string): string {
  const key = createHmac("sha256", encryptionKey())
    .update("fleet-intelligence:identifier-index:v1")
    .digest();

  return createHmac("sha256", key).update(identifier).digest("hex");
}

export function hashLoginAttempt(identifier: string, ipAddress: string): string {
  const key = createHmac("sha256", encryptionKey())
    .update("fleet-intelligence:login-throttle:v1")
    .digest();

  return createHmac("sha256", key)
    .update(`${identifier}:${ipAddress}`)
    .digest("hex");
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}
