import { Router } from "express";
import {
  getMyProfileController,
  updateMyProfileController,
} from "./user.controller";
import { authenticate } from "../../common/middleware/auth.middleware";

const router = Router();

router.use(authenticate);

router.get("/me", getMyProfileController);
router.patch("/me", updateMyProfileController);

export default router;
