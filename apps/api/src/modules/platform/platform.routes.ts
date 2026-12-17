import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import {
  createPlatformAppointmentController,
  revokePlatformAppointmentController,
} from "./platform-appointment.controller";
import {
  createPlatformEmployeeController,
  changePlatformEmployeeStatusController,
  listPlatformEmployeesController,
  getPlatformEmployeeController,
  getPlatformEmployeeHistoryController,
  listPlatformEmployeeAppointmentsController,
} from "./platform-employee.controller";

const router = Router();

router.use(authenticate);

router.post("/employees", createPlatformEmployeeController);

router.post("/appointments", createPlatformAppointmentController);

router.post(
  "/appointments/:appointmentId/revoke",
  revokePlatformAppointmentController,
);

router.patch(
  "/employees/:employeeId/status",
  changePlatformEmployeeStatusController,
);

router.get("/employees", listPlatformEmployeesController);
router.get(
  "/employees/:employeeId/history",
  getPlatformEmployeeHistoryController,
);
router.get(
  "/employees/:employeeId/appointments",
  listPlatformEmployeeAppointmentsController,
);
router.get("/employees/:employeeId", getPlatformEmployeeController);

export default router;
