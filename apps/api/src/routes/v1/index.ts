import { Router } from "express";
import userRoutes from "../../modules/users/user.routes";
import authRoutes from "../../modules/auth/auth.routes";
import platformRoutes from "../../modules/platform/platform.routes";

const router = Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/platform", platformRoutes);

export default router;
