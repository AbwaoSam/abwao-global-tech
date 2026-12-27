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
import {
  listPlatformOrganizationsController,
  getPlatformOrganizationController,
  listPlatformOrganizationMembershipsController,
  listPlatformOrganizationEnforcementCasesController,
} from "./platform-organization.controller";

const router = Router();

router.use(authenticate);

// Platform employee administration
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

// Platform-wide organization oversight
router.get("/organizations", listPlatformOrganizationsController);
router.get(
  "/organizations/:organizationId/memberships",
  listPlatformOrganizationMembershipsController,
);
router.get(
  "/organizations/:organizationId/enforcement-cases",
  listPlatformOrganizationEnforcementCasesController,
);
router.get("/organizations/:organizationId", getPlatformOrganizationController);

export default router;
