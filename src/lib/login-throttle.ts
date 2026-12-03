import "server-only";
import { prisma } from "@/lib/db";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const BLOCK_MS = 15 * 60 * 1000;

export class LoginRateLimitError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super("Too many sign-in attempts");
    this.name = "LoginRateLimitError";
  }
}

export async function assertLoginAllowed(key: string) {
  const row = await prisma.loginThrottle.findUnique({ where: { key } });
  if (!row) return;

  const now = Date.now();
  if (row.blockedUntil && row.blockedUntil.getTime() > now) {
    throw new LoginRateLimitError(
      Math.ceil((row.blockedUntil.getTime() - now) / 1000)
    );
  }

  if (now - row.windowStartedAt.getTime() > WINDOW_MS) {
    await prisma.loginThrottle.delete({ where: { key } });
  }
}

export async function recordLoginFailure(key: string) {
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const row = await tx.loginThrottle.findUnique({ where: { key } });

    if (!row || now.getTime() - row.windowStartedAt.getTime() > WINDOW_MS) {
      await tx.loginThrottle.upsert({
        where: { key },
        create: { key, failures: 1, windowStartedAt: now },
        update: { failures: 1, windowStartedAt: now, blockedUntil: null }
      });
      return;
    }

    const failures = row.failures + 1;
    await tx.loginThrottle.update({
      where: { key },
      data: {
        failures,
        blockedUntil: failures >= MAX_FAILURES
          ? new Date(now.getTime() + BLOCK_MS)
          : row.blockedUntil
      }
    });
  });
}

export async function clearLoginFailures(key: string) {
  await prisma.loginThrottle.deleteMany({ where: { key } });
}
