CREATE TABLE "OnTime2Account" (
    "id" TEXT NOT NULL,
    "identifierHash" TEXT NOT NULL,
    "identifierCiphertext" TEXT NOT NULL,
    "passwordCiphertext" TEXT NOT NULL,
    "accessTokenCiphertext" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "lastAuthenticatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OnTime2Account_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AppSession" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LoginThrottle" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LoginThrottle_pkey" PRIMARY KEY ("key")
);

CREATE UNIQUE INDEX "OnTime2Account_identifierHash_key" ON "OnTime2Account"("identifierHash");
CREATE INDEX "OnTime2Account_updatedAt_idx" ON "OnTime2Account"("updatedAt");
CREATE UNIQUE INDEX "AppSession_tokenHash_key" ON "AppSession"("tokenHash");
CREATE INDEX "AppSession_accountId_idx" ON "AppSession"("accountId");
CREATE INDEX "AppSession_expiresAt_idx" ON "AppSession"("expiresAt");

ALTER TABLE "AppSession"
ADD CONSTRAINT "AppSession_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "OnTime2Account"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
