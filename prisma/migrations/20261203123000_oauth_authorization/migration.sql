CREATE TABLE "OAuthClient" (
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "redirectUris" JSONB NOT NULL,
    "grantTypes" JSONB NOT NULL,
    "responseTypes" JSONB NOT NULL,
    "tokenEndpointAuthMethod" TEXT NOT NULL DEFAULT 'none',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OAuthClient_pkey" PRIMARY KEY ("clientId")
);

CREATE TABLE "OAuthAuthorizationCode" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "codeChallengeMethod" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OAuthAuthorizationCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OAuthAccessToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "OAuthAccessToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OAuthRefreshToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "OAuthRefreshToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OAuthAuthorizationCode_codeHash_key" ON "OAuthAuthorizationCode"("codeHash");
CREATE INDEX "OAuthAuthorizationCode_expiresAt_idx" ON "OAuthAuthorizationCode"("expiresAt");
CREATE INDEX "OAuthAuthorizationCode_accountId_idx" ON "OAuthAuthorizationCode"("accountId");
CREATE UNIQUE INDEX "OAuthAccessToken_tokenHash_key" ON "OAuthAccessToken"("tokenHash");
CREATE INDEX "OAuthAccessToken_expiresAt_idx" ON "OAuthAccessToken"("expiresAt");
CREATE INDEX "OAuthAccessToken_accountId_idx" ON "OAuthAccessToken"("accountId");
CREATE UNIQUE INDEX "OAuthRefreshToken_tokenHash_key" ON "OAuthRefreshToken"("tokenHash");
CREATE INDEX "OAuthRefreshToken_expiresAt_idx" ON "OAuthRefreshToken"("expiresAt");
CREATE INDEX "OAuthRefreshToken_accountId_idx" ON "OAuthRefreshToken"("accountId");

ALTER TABLE "OAuthAuthorizationCode"
ADD CONSTRAINT "OAuthAuthorizationCode_clientId_fkey"
FOREIGN KEY ("clientId") REFERENCES "OAuthClient"("clientId")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OAuthAuthorizationCode"
ADD CONSTRAINT "OAuthAuthorizationCode_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "OnTime2Account"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OAuthAccessToken"
ADD CONSTRAINT "OAuthAccessToken_clientId_fkey"
FOREIGN KEY ("clientId") REFERENCES "OAuthClient"("clientId")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OAuthAccessToken"
ADD CONSTRAINT "OAuthAccessToken_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "OnTime2Account"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OAuthRefreshToken"
ADD CONSTRAINT "OAuthRefreshToken_clientId_fkey"
FOREIGN KEY ("clientId") REFERENCES "OAuthClient"("clientId")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OAuthRefreshToken"
ADD CONSTRAINT "OAuthRefreshToken_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "OnTime2Account"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
