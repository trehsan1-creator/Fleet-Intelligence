import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { hashSessionToken } from "@/lib/crypto";

export const OAUTH_SCOPE = "fleet.read";
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const REFRESH_TOKEN_TTL_DAYS = 30;
const AUTH_CODE_TTL_SECONDS = 5 * 60;

export function oauthBaseUrl(): string {
  const configured = process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL;
  const fallback = "https://fleet-intelligence-kt08.onrender.com";
  return new URL(configured || fallback).origin;
}

export function mcpResourceUri(): string {
  return \`\${oauthBaseUrl()}/api/mcp\`;
}

export function protectedResourceMetadataUrl(): string {
  return \`\${oauthBaseUrl()}/.well-known/oauth-protected-resource/api/mcp\`;
}

export function oauthAuthorizationChallenge(): string {
  return \`Bearer resource_metadata="\${protectedResourceMetadataUrl()}", error="invalid_token", error_description="Connect your OnTime2 account to Farzam Intelligence."\`;
}

export async function registerOAuthClient(input: {
  clientName: string;
  redirectUris: string[];
}) {
  const clientId = \`fi_client_\${randomBytes(24).toString("base64url")}\`;
  return prisma.oAuthClient.create({
    data: {
      clientId,
      clientName: input.clientName.slice(0, 120) || "MCP client",
      redirectUris: input.redirectUris,
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      tokenEndpointAuthMethod: "none"
    }
  });
}

export async function getOAuthClient(clientId: string) {
  return prisma.oAuthClient.findUnique({ where: { clientId } });
}

export function oauthClientAllowsRedirect(client: { redirectUris: unknown }, redirectUri: string) {
  return Array.isArray(client.redirectUris) &&
    client.redirectUris.some((value) => typeof value === "string" && value === redirectUri);
}

export async function createOAuthAuthorizationCode(input: {
  clientId: string;
  accountId: string;
  redirectUri: string;
  resource: string;
  scope: string;
  codeChallenge: string;
}) {
  const code = randomBytes(32).toString("base64url");
  await prisma.oAuthAuthorizationCode.create({
    data: {
      codeHash: hashSessionToken(code),
      clientId: input.clientId,
      accountId: input.accountId,
      redirectUri: input.redirectUri,
      resource: input.resource,
      scope: input.scope,
      codeChallenge: input.codeChallenge,
      codeChallengeMethod: "S256",
      expiresAt: new Date(Date.now() + AUTH_CODE_TTL_SECONDS * 1000)
    }
  });
  return code;
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function verifyPkce(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const calculated = createHash("sha256").update(verifier).digest("base64url");
  return safeEqual(calculated, challenge);
}

async function issueTokenPair(input: {
  clientId: string;
  accountId: string;
  resource: string;
  scope: string;
}) {
  const accessToken = \`fi_at_\${randomBytes(32).toString("base64url")}\`;
  const refreshToken = \`fi_rt_\${randomBytes(48).toString("base64url")}\`;
  const now = new Date();
  const accessExpiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000);
  const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.oAuthAccessToken.create({
      data: {
        tokenHash: hashSessionToken(accessToken),
        clientId: input.clientId,
        accountId: input.accountId,
        resource: input.resource,
        scope: input.scope,
        expiresAt: accessExpiresAt
      }
    }),
    prisma.oAuthRefreshToken.create({
      data: {
        tokenHash: hashSessionToken(refreshToken),
        clientId: input.clientId,
        accountId: input.accountId,
        resource: input.resource,
        scope: input.scope,
        expiresAt: refreshExpiresAt
      }
    })
  ]);

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: input.scope
  };
}

export async function exchangeOAuthAuthorizationCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
  resource: string;
}) {
  const record = await prisma.oAuthAuthorizationCode.findUnique({
    where: { codeHash: hashSessionToken(input.code) }
  });

  if (
    !record ||
    record.clientId !== input.clientId ||
    record.redirectUri !== input.redirectUri ||
    record.resource !== input.resource ||
    record.expiresAt.getTime() <= Date.now() ||
    record.usedAt ||
    record.codeChallengeMethod !== "S256" ||
    !verifyPkce(input.codeVerifier, record.codeChallenge)
  ) {
    return null;
  }

  const consumed = await prisma.oAuthAuthorizationCode.updateMany({
    where: {
      id: record.id,
      usedAt: null,
      expiresAt: { gt: new Date() }
    },
    data: { usedAt: new Date() }
  });

  if (consumed.count !== 1) return null;

  return issueTokenPair({
    clientId: record.clientId,
    accountId: record.accountId,
    resource: record.resource,
    scope: record.scope
  });
}

export async function refreshOAuthToken(input: {
  refreshToken: string;
  clientId: string;
  resource: string;
}) {
  const record = await prisma.oAuthRefreshToken.findUnique({
    where: { tokenHash: hashSessionToken(input.refreshToken) }
  });

  if (
    !record ||
    record.clientId !== input.clientId ||
    record.resource !== input.resource ||
    record.revokedAt ||
    record.expiresAt.getTime() <= Date.now()
  ) {
    return null;
  }

  const consumed = await prisma.oAuthRefreshToken.updateMany({
    where: {
      id: record.id,
      revokedAt: null,
      expiresAt: { gt: new Date() }
    },
    data: { revokedAt: new Date() }
  });

  if (consumed.count !== 1) return null;

  return issueTokenPair({
    clientId: record.clientId,
    accountId: record.accountId,
    resource: record.resource,
    scope: record.scope
  });
}

export async function resolveOAuthAccessToken(token: string) {
  if (!token.startsWith("fi_at_") || token.length > 160) return null;

  const record = await prisma.oAuthAccessToken.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: {
      accountId: true,
      resource: true,
      scope: true,
      expiresAt: true,
      revokedAt: true
    }
  });

  if (
    !record ||
    record.revokedAt ||
    record.expiresAt.getTime() <= Date.now() ||
    record.resource !== mcpResourceUri() ||
    !record.scope.split(/\s+/).includes(OAUTH_SCOPE)
  ) {
    return null;
  }

  return { accountId: record.accountId };
}

export async function revokeOAuthToken(token: string) {
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const [access, refresh] = await Promise.all([
    prisma.oAuthAccessToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: now }
    }),
    prisma.oAuthRefreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: now }
    })
  ]);
  return access.count + refresh.count > 0;
}
