import type { Request, Response, NextFunction } from "express";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import {
  createPlatformEmployee,
  changePlatformEmployeeStatus,
  listPlatformEmployees,
  getPlatformEmployee,
  getPlatformEmployeeHistory,
  listPlatformEmployeeAppointments,
} from "./platform-employee.service";
import {
  createPlatformEmployeeSchema,
  changePlatformEmployeeStatusSchema,
  listPlatformEmployeesSchema,
  platformEmployeeParamsSchema,
  listEmployeeAppointmentsSchema,
} from "./platform-employee.schema";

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

export const createPlatformEmployeeController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const input = createPlatformEmployeeSchema.parse(req.body);
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const employee = await createPlatformEmployee(
      actorEmployeeId,
      req.user!.id,
      input,
    );

    return res.status(201).json({
      success: true,
      message: "Platform employee created successfully",
      data: employee,
    });
  } catch (error) {
    next(error);
  }
};

export const changePlatformEmployeeStatusController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const employeeId = req.params.employeeId;

    if (typeof employeeId !== "string" || !employeeId) {
      throw new AppError("A valid employee ID is required", 400);
    }

    const input = changePlatformEmployeeStatusSchema.parse(req.body);
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const result = await changePlatformEmployeeStatus(
      actorEmployeeId,
      employeeId,
      input.status,
      input.reason,
    );

    return res.status(200).json({
      success: true,
      message: "Platform employee status updated successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const listPlatformEmployeesController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const filters = listPlatformEmployeesSchema.parse(req.query);
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const result = await listPlatformEmployees(actorEmployeeId, filters);

    return res.status(200).json({
      success: true,
      message: "Platform employees retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getPlatformEmployeeController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const params = platformEmployeeParamsSchema.parse({
      employeeId: req.params.employeeId,
    });
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const result = await getPlatformEmployee(
      actorEmployeeId,
      params.employeeId,
    );

    return res.status(200).json({
      success: true,
      message: "Platform employee retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getPlatformEmployeeHistoryController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const params = platformEmployeeParamsSchema.parse({
      employeeId: req.params.employeeId,
    });
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const result = await getPlatformEmployeeHistory(
      actorEmployeeId,
      params.employeeId,
    );

    return res.status(200).json({
      success: true,
      message: "Employment history retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const listPlatformEmployeeAppointmentsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const params = platformEmployeeParamsSchema.parse({
      employeeId: req.params.employeeId,
    });
    const filters = listEmployeeAppointmentsSchema.parse(req.query);
    const actorEmployeeId = await getActingEmployeeId(req.user!.id);

    const result = await listPlatformEmployeeAppointments(
      actorEmployeeId,
      params.employeeId,
      filters,
    );

    return res.status(200).json({
      success: true,
      message: "Platform employee appointments retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
