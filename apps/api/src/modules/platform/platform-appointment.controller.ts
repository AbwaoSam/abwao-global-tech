import type { Request, Response, NextFunction } from "express";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import {
  createPlatformAppointment,
  revokePlatformAppointment,
} from "./platform-appointment.service";
import {
  createPlatformAppointmentSchema,
  revokePlatformAppointmentSchema,
} from "./platform-appointment.schema";

const getActingEmployeeId = async (userId: string): Promise<string> => {
  const employee = await prisma.platformEmployee.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (!employee) {
    throw new AppError("Platform employee access required", 403);
  }

  return employee.id;
};

export const createPlatformAppointmentController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const input = createPlatformAppointmentSchema.parse(req.body);
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const result = await createPlatformAppointment(
      actorEmployeeId,
      input.targetEmployeeId,
      input.roleCode,
      input.reason,
    );

    return res.status(201).json({
      success: true,
      message: "Platform appointment created successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const revokePlatformAppointmentController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const appointmentId = req.params.appointmentId;

    if (typeof appointmentId !== "string" || !appointmentId) {
      throw new AppError("A valid appointment ID is required", 400);
    }

    const input = revokePlatformAppointmentSchema.parse(req.body);
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const appointment = await revokePlatformAppointment(
      actorEmployeeId,
      appointmentId,
      input.reason,
    );

    return res.status(200).json({
      success: true,
      message: "Platform appointment revoked successfully",
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
};
