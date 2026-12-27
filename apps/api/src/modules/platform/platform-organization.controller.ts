import type { Request, Response, NextFunction } from "express";
import {
  listPlatformOrganizations,
  getPlatformOrganization,
  listPlatformOrganizationMemberships,
  listPlatformOrganizationEnforcementCases,
} from "./platform-organization.service";
import {
  listPlatformOrganizationsSchema,
  platformOrganizationParamsSchema,
  listPlatformOrganizationMembershipsSchema,
  listPlatformOrganizationEnforcementCasesSchema,
} from "./platform-organization.schema";

export const listPlatformOrganizationsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const filters = listPlatformOrganizationsSchema.parse(req.query);
    const result = await listPlatformOrganizations(req.user!.id, filters);

    return res.status(200).json({
      success: true,
      message: "Platform organizations retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getPlatformOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const params = platformOrganizationParamsSchema.parse({
      organizationId: req.params.organizationId,
    });

    const result = await getPlatformOrganization(
      req.user!.id,
      params.organizationId,
    );

    return res.status(200).json({
      success: true,
      message: "Platform organization retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const listPlatformOrganizationMembershipsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const params = platformOrganizationParamsSchema.parse({
      organizationId: req.params.organizationId,
    });
    const filters = listPlatformOrganizationMembershipsSchema.parse(req.query);

    const result = await listPlatformOrganizationMemberships(
      req.user!.id,
      params.organizationId,
      filters,
    );

    return res.status(200).json({
      success: true,
      message: "Organization memberships retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const listPlatformOrganizationEnforcementCasesController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const params = platformOrganizationParamsSchema.parse({
      organizationId: req.params.organizationId,
    });
    const filters = listPlatformOrganizationEnforcementCasesSchema.parse(
      req.query,
    );

    const result = await listPlatformOrganizationEnforcementCases(
      req.user!.id,
      params.organizationId,
      filters,
    );

    return res.status(200).json({
      success: true,
      message: "Organization enforcement cases retrieved successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
