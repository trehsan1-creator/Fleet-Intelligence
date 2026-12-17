import "server-only";
import { prisma } from "@/lib/db";
import {
  decryptSecret,
  encryptSecret,
  hashApiKey,
  hashIdentifier,
  hashSessionToken,
  newMcpApiKey,
  newSessionToken
} from "@/lib/crypto";
import {
  callOnTime2,
  normalizeIdentifier,
  signInToOnTime2
} from "@/lib/ontime2";

const SESSION_DAYS = 30;
const TOKEN_EARLY_RENEWAL_MS = 60_000;
const refreshInFlight = new Map<string, Promise<string>>();
// Identity comes only from the authenticated upstream login response, never from MCP input.
const upstreamUserIds = new Map<string, {userId:number; expiresAt:number}>();
function rememberUserId(accountId:string,userId:number|null) {
  upstreamUserIds.delete(accountId);
  if(userId===null)return;
  if(upstreamUserIds.size>=256) {
    const oldest=upstreamUserIds.keys().next().value;
    if(oldest!==undefined)upstreamUserIds.delete(oldest);
  }
  upstreamUserIds.set(accountId,{userId,expiresAt:Date.now()+15*60*1000});
}

function tokenIsUsable(expiresAt: Date | null): boolean {
  if (!expiresAt) return true;
  return expiresAt.getTime() > Date.now() + TOKEN_EARLY_RENEWAL_MS;
}

export function maskIdentifier(identifier: string): string {
  if (identifier.includes("@")) {
    const [name, domain] = identifier.split("@");
    const visible = name.length > 2 ? name.slice(0, 2) : name.slice(0, 1);
    return `${visible}${"•".repeat(Math.max(2, name.length - visible.length))}@${domain}`;
  }
  const digits = identifier.replace(/\D/g, "");
  return digits.length >= 4
    ? `${"•".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`
    : "••••";
}

export async function connectOnTime2Account(identifierInput: string, password: string) {
  const identifier = normalizeIdentifier(identifierInput);
  const auth = await signInToOnTime2(identifier, password);
  const identifierHash = hashIdentifier(identifier);

  const account = await prisma.onTime2Account.upsert({
    where: { identifierHash },
    create: {
      identifierHash,
      identifierCiphertext: encryptSecret(identifier),
      passwordCiphertext: encryptSecret(password),
      accessTokenCiphertext: encryptSecret(auth.accessToken),
      accessTokenExpiresAt: auth.expiresAt,
      lastAuthenticatedAt: new Date()
    },
    update: {
      identifierCiphertext: encryptSecret(identifier),
      passwordCiphertext: encryptSecret(password),
      accessTokenCiphertext: encryptSecret(auth.accessToken),
      accessTokenExpiresAt: auth.expiresAt,
      lastAuthenticatedAt: new Date()
    }
  });
  rememberUserId(account.id,auth.userId);
  return account;
}

export async function createAppSession(accountId: string) {
  const rawToken = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await prisma.appSession.create({
    data: {
      accountId,
      tokenHash: hashSessionToken(rawToken),
      expiresAt
    }
  });

  return { rawToken, expiresAt };
}

export async function resolveAppSession(rawToken: string) {
  const session = await prisma.appSession.findUnique({
    where: { tokenHash: hashSessionToken(rawToken) },
    include: { account: true }
  });

  if (!session) return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.appSession.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }

  return {
    accountId: session.accountId,
    identifier: decryptSecret(session.account.identifierCiphertext)
  };
}

export async function deleteAppSession(rawToken: string) {
  await prisma.appSession.deleteMany({
    where: { tokenHash: hashSessionToken(rawToken) }
  });
}

async function loginAndSave(accountId: string): Promise<string> {
  const account = await prisma.onTime2Account.findUnique({
    where: { id: accountId }
  });
  if (!account) throw new Error("Connected OnTime2 account not found");

  const identifier = decryptSecret(account.identifierCiphertext);
  const password = decryptSecret(account.passwordCiphertext);
  const auth = await signInToOnTime2(identifier, password);

  await prisma.onTime2Account.update({
    where: { id: accountId },
    data: {
      accessTokenCiphertext: encryptSecret(auth.accessToken),
      accessTokenExpiresAt: auth.expiresAt,
      lastAuthenticatedAt: new Date()
    }
  });

  rememberUserId(accountId,auth.userId);
  return auth.accessToken;
}

async function renewToken(accountId: string, rejectedToken?: string): Promise<string> {
  const existing = refreshInFlight.get(accountId);
  if (existing) return existing;

  const operation = (async () => {
    if (rejectedToken) {
      const current = await prisma.onTime2Account.findUnique({
        where: { id: accountId }
      });
      if (current?.accessTokenCiphertext) {
        const currentToken = decryptSecret(current.accessTokenCiphertext);
        if (currentToken !== rejectedToken && tokenIsUsable(current.accessTokenExpiresAt)) {
          return currentToken;
        }
      }
    }

    return loginAndSave(accountId);
  })();

  refreshInFlight.set(accountId, operation);
  try {
    return await operation;
  } finally {
    refreshInFlight.delete(accountId);
  }
}

async function validAccessToken(accountId: string): Promise<string> {
  const account = await prisma.onTime2Account.findUnique({
    where: { id: accountId }
  });
  if (!account) throw new Error("Connected OnTime2 account not found");

  if (account.accessTokenCiphertext && tokenIsUsable(account.accessTokenExpiresAt)) {
    return decryptSecret(account.accessTokenCiphertext);
  }

  return renewToken(accountId);
}

export async function requestOnTime2(
  accountId: string,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const firstToken = await validAccessToken(accountId);
  const firstResponse = await callOnTime2(firstToken, path, init);

  if (firstResponse.status !== 401) return firstResponse;

  const replacementToken = await renewToken(accountId, firstToken);
  return callOnTime2(replacementToken, path, init);
}

export async function getAuthenticatedOnTime2UserId(accountId:string):Promise<number> {
  const cached=upstreamUserIds.get(accountId);
  if(cached && cached.expiresAt>Date.now()) return cached.userId;
  // Existing accounts need one authenticated login to obtain the authoritative user ID.
  await renewToken(accountId);
  const identity=upstreamUserIds.get(accountId);
  if(!identity || identity.expiresAt<=Date.now()) throw new Error("OnTime2 login did not return a valid user ID; notifications unavailable.");
  return identity.userId;
}

export async function disconnectOnTime2Account(accountId: string) {
  upstreamUserIds.delete(accountId);
  await prisma.onTime2Account.delete({ where: { id: accountId } });
}

export async function getMcpApiKeyInfo(accountId: string) {
  const account = await prisma.onTime2Account.findUnique({
    where: { id: accountId },
    select: {
      apiKeyHash: true,
      apiKeyPrefix: true,
      apiKeyCreatedAt: true,
      apiKeyLastUsedAt: true
    }
  });

  if (!account) throw new Error("Connected OnTime2 account not found");

  return {
    hasApiKey: Boolean(account.apiKeyHash),
    prefix: account.apiKeyPrefix,
    createdAt: account.apiKeyCreatedAt?.toISOString() ?? null,
    lastUsedAt: account.apiKeyLastUsedAt?.toISOString() ?? null
  };
}

export async function rotateMcpApiKey(accountId: string) {
  const apiKey = newMcpApiKey();
  const createdAt = new Date();
  const prefix = apiKey.slice(0, 16);

  await prisma.onTime2Account.update({
    where: { id: accountId },
    data: {
      apiKeyHash: hashApiKey(apiKey),
      apiKeyPrefix: prefix,
      apiKeyCreatedAt: createdAt,
      apiKeyLastUsedAt: null
    }
  });

  return {
    apiKey,
    hasApiKey: true,
    prefix,
    createdAt: createdAt.toISOString(),
    lastUsedAt: null
  };
}

export async function revokeMcpApiKey(accountId: string) {
  await prisma.onTime2Account.update({
    where: { id: accountId },
    data: {
      apiKeyHash: null,
      apiKeyPrefix: null,
      apiKeyCreatedAt: null,
      apiKeyLastUsedAt: null
    }
  });
}

export async function resolveMcpApiKey(apiKey: string) {
  if (!apiKey.startsWith("fi_live_") || apiKey.length > 128) return null;

  const account = await prisma.onTime2Account.findUnique({
    where: { apiKeyHash: hashApiKey(apiKey) },
    select: { id: true }
  });

  if (!account) return null;

  await prisma.onTime2Account.update({
    where: { id: account.id },
    data: { apiKeyLastUsedAt: new Date() }
  }).catch(() => undefined);

  return { accountId: account.id };
}
