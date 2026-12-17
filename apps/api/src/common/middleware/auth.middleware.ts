import type { RequestHandler } from "express";
import prisma from "../../config/prisma";
import { AppError } from "../errors/app-error";
import { verifyAccessToken } from "../../modules/auth/token.service";

export const authenticate: RequestHandler = async (req, _res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError("Authentication required", 401);
  }

  const token = authHeader.slice(7).trim();

  if (!token) {
    throw new AppError("Authentication required", 401);
  }

  const payload = await verifyAccessToken(token);

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      id: true,
      email: true,
      isActive: true,
      tokenVersion: true,
    },
  });

  if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) {
    throw new AppError("Invalid or expired access token", 401);
  }

  req.user = {
    id: user.id,
    email: user.email,
    tokenVersion: user.tokenVersion,
  };

  next();
};
