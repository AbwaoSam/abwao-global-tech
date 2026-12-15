import { Request, Response, NextFunction } from "express";
import {
  verifyEmailToken,
  resendVerificationEmail,
} from "./email-verification.service";
import { AppError } from "../../common/errors/app-error";
import {
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "./auth.schema";
import {
  requestPasswordReset,
  resetUserPassword,
} from "./password-reset.service";
import { registerUser, loginUser } from "./auth.service";
import { registerSchema, loginSchema } from "./auth.schema";

export const registerController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const validatedData = registerSchema.parse(req.body);

    const user = await registerUser(validatedData);

    return res.status(201).json({
      success: true,
      message: "Account registered successfully",
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

export const loginController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const validatedData = loginSchema.parse(req.body);

    const result = await loginUser(validatedData);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: result.user,
        accessToken: result.accessToken,
        tokenType: "Bearer",
        expiresIn: process.env.JWT_EXPIRES_IN || "15m",
      },
    });
  } catch (error) {
    next(error);
  }
};

export const verifyEmailController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const token = req.query.token;

    if (typeof token !== "string") {
      throw new AppError("A valid verification token is required", 400);
    }

    await verifyEmailToken(token);

    return res.status(200).json({
      success: true,
      message: "Email address verified successfully",
    });
  } catch (error) {
    next(error);
  }
};

export const resendVerificationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { email } = resendVerificationSchema.parse(req.body);

    await resendVerificationEmail(email);

    return res.status(200).json({
      success: true,
      message:
        "If an unverified account exists for that email, a verification link will be sent.",
    });
  } catch (error) {
    next(error);
  }
};

export const forgotPasswordController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);

    await requestPasswordReset(email);

    return res.status(200).json({
      success: true,
      message:
        "If an account exists for that email, a password reset link will be sent.",
    });
  } catch (error) {
    next(error);
  }
};

export const resetPasswordController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const validatedData = resetPasswordSchema.parse(req.body);

    await resetUserPassword(validatedData);

    return res.status(200).json({
      success: true,
      message:
        "Password reset successfully. Please log in with your new password.",
    });
  } catch (error) {
    next(error);
  }
};
