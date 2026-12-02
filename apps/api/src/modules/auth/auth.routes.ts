import { Router } from "express";
import {
  registerController,
  loginController,
  verifyEmailController,
  resendVerificationController,
} from "./auth.controller";

const router = Router();

router.post("/register", registerController);
router.post("/login", loginController);
router.get("/verify-email", verifyEmailController);
router.post("/resend-verification", resendVerificationController);

export default router;