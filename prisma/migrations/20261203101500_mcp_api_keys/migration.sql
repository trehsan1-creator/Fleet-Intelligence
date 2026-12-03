ALTER TABLE "OnTime2Account"
ADD COLUMN "apiKeyHash" TEXT,
ADD COLUMN "apiKeyPrefix" TEXT,
ADD COLUMN "apiKeyCreatedAt" TIMESTAMP(3),
ADD COLUMN "apiKeyLastUsedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "OnTime2Account_apiKeyHash_key"
ON "OnTime2Account"("apiKeyHash");
