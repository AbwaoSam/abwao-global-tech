
import { createHash, randomBytes } from "node:crypto";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import { sendVerificationEmail } from "./email.service";

const TOKEN_BYTES = 32;
const TOKEN_EXPIRY_HOURS = 24;

const generateVerificationToken = (): string => {
  return randomBytes(TOKEN_BYTES).toString("hex");
};

const hashVerificationToken = (token: string): string => {
  return createHash("sha256").update(token).digest("hex");
};

export const createEmailVerificationToken = async (
  userId: string,
  email: string
): Promise<void> => {
  // Invalidate any previous unused verification tokens for this user.
  await prisma.emailVerificationToken.deleteMany({
    where: {
      userId,
      usedAt: null,
    },
  });

  const token = generateVerificationToken();
  const tokenHash = hashVerificationToken(token);

  const expiresAt = new Date(
    Date.now() + TOKEN_EXPIRY_HOURS * 60 * 60 * 1000
  );

  await prisma.emailVerificationToken.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
    },
  });

  const verificationUrl =
    `${process.env.API_BASE_URL}/api/v1/auth/verify-email?token=${token}`;

  try {
    await sendVerificationEmail(email, verificationUrl);
  } catch {
    await prisma.emailVerificationToken.deleteMany({
      where: { tokenHash },
    });

    throw new AppError(
      "Unable to send verification email. Please try again later.",
      503
    );
  }
};


export const verifyEmailToken = async (token: string): Promise<void> => {
  if (!token || token.length !== TOKEN_BYTES * 2) {
    throw new AppError("Invalid or expired verification link", 400);
  }

  const tokenHash = hashVerificationToken(token);

  const verificationToken =
    await prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
    });

  if (!verificationToken) {
    throw new AppError("Invalid or expired verification link", 400);
  }

  if (verificationToken.usedAt) {
    throw new AppError("This verification link has already been used", 400);
  }

  if (verificationToken.expiresAt <= new Date()) {
    throw new AppError("This verification link has expired", 400);
  }

  await prisma.$transaction(async (tx) => {
    // Atomically claim the token so concurrent requests cannot reuse it.
    const claimedToken = await tx.emailVerificationToken.updateMany({
      where: {
        id: verificationToken.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        usedAt: new Date(),
      },
    });

    if (claimedToken.count !== 1) {
      throw new AppError("Invalid or expired verification link", 400);
    }

    await tx.user.update({
      where: { id: verificationToken.userId },
      data: { emailVerified: true },
    });
  });
};

export const resendVerificationEmail = async (
  email: string
): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      isActive: true,
    },
  });

  // Do nothing if the account does not exist, is already verified,
  // or is inactive. This prevents revealing account status.
  if (!user || user.emailVerified || !user.isActive) {
    return;
  }

  try {
    await createEmailVerificationToken(user.id, user.email);
  } catch (error) {
    // Keep the response indistinguishable if email delivery fails.
    if (error instanceof AppError && error.statusCode === 503) {
      return;
    }

    throw error;
  }
};
