import { AppError } from "../../common/errors/app-error";

const JWT_ALGORITHM = "HS256";
const JWT_ISSUER = "agte-api";
const JWT_AUDIENCE = "agte-client";

const getJwtSecret = (): Uint8Array => {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET environment variable is not configured");
  }

  const secretBytes = new TextEncoder().encode(secret);

  if (secretBytes.byteLength < 32) {
    throw new Error("JWT_SECRET must contain at least 32 bytes");
  }

  return secretBytes;
};

export interface AccessTokenPayload {
  userId: string;
  tokenVersion: number;
}

export const generateAccessToken = async (
  payload: AccessTokenPayload,
): Promise<string> => {
  const { SignJWT } = await import("jose");
  const secret = getJwtSecret();

  return new SignJWT({
    tokenVersion: payload.tokenVersion,
  })
    .setProtectedHeader({ alg: JWT_ALGORITHM })
    .setSubject(payload.userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(process.env.JWT_EXPIRES_IN || "15m")
    .sign(secret);
};

export const verifyAccessToken = async (
  token: string,
): Promise<AccessTokenPayload> => {
  const { jwtVerify } = await import("jose");
  const secret = getJwtSecret();

  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      typeof payload.sub !== "string" ||
      typeof payload.tokenVersion !== "number" ||
      !Number.isInteger(payload.tokenVersion)
    ) {
      throw new AppError("Invalid access token", 401);
    }

    return {
      userId: payload.sub,
      tokenVersion: payload.tokenVersion,
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError("Invalid or expired access token", 401);
  }
};
