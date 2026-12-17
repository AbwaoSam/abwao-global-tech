import { createHash, randomBytes } from "node:crypto";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import { sendPasswordResetEmail } from "./email.service";
import bcrypt from "bcryptjs";
import type { ResetPasswordInput } from "./auth.schema";

const TOKEN_BYTES = 32;
const TOKEN_EXPIRY_HOURS = 1;
const SALT_ROUNDS = 12;

const generatePasswordResetToken = (): string => {
  return randomBytes(TOKEN_BYTES).toString("hex");
};

const hashPasswordResetToken = (token: string): string => {
  return createHash("sha256").update(token).digest("hex");
};

export const createPasswordResetToken = async (
  userId: string,
  email: string,
): Promise<void> => {
  // Invalidate previous unused reset tokens for this user.
  await prisma.passwordResetToken.deleteMany({
    where: {
      userId,
      usedAt: null,
    },
  });

  const token = generatePasswordResetToken();
  const tokenHash = hashPasswordResetToken(token);

  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_HOURS * 60 * 60 * 1000);

  await prisma.passwordResetToken.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
    },
  });

  const resetUrl = `${process.env.API_BASE_URL}/api/v1/auth/reset-password?token=${token}`;

  try {
    await sendPasswordResetEmail(email, resetUrl);
  } catch {
    await prisma.passwordResetToken.deleteMany({
      where: { tokenHash },
    });

    throw new AppError(
      "Unable to send password reset email. Please try again later.",
      503,
    );
  }
};

export const requestPasswordReset = async (email: string): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      isActive: true,
    },
  });

  // Do nothing for nonexistent or inactive accounts.
  if (!user || !user.isActive) {
    return;
  }

  await createPasswordResetToken(user.id, user.email);
};

export const resetUserPassword = async (
  data: ResetPasswordInput,
): Promise<void> => {
  const tokenHash = hashPasswordResetToken(data.token);

  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (!resetToken) {
    throw new AppError("Invalid or expired password reset link", 400);
  }

  if (resetToken.usedAt) {
    throw new AppError("This password reset link has already been used", 400);
  }

  if (resetToken.expiresAt <= new Date()) {
    throw new AppError("This password reset link has expired", 400);
  }

  const hashedPassword = await bcrypt.hash(data.password, SALT_ROUNDS);

  await prisma.$transaction(async (tx) => {
    // Atomically claim the token to prevent concurrent reuse.
    const claimedToken = await tx.passwordResetToken.updateMany({
      where: {
        id: resetToken.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: {
        usedAt: new Date(),
      },
    });

    if (claimedToken.count !== 1) {
      throw new AppError("Invalid or expired password reset link", 400);
    }

    await tx.user.update({
      where: { id: resetToken.userId },
      data: {
        password: hashedPassword,
        tokenVersion: {
          increment: 1,
        },
      },
    });
  });
};
