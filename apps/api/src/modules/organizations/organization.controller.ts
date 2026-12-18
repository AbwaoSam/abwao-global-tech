import type { Request, Response, NextFunction } from "express";
import {
  createOrganization,
  archiveOrganization,
  restoreOrganization,
} from "./organization.service";
import {
  changeOrganizationMemberRole,
  removeOrganizationMember,
  leaveOrganization,
  transferOrganizationOwnership,
} from "./organization-membership.service";
import {
  createOrganizationInvitation,
  acceptOrganizationInvitation,
  revokeOrganizationInvitation,
} from "./organization-invitation.service";

import { createOrganizationSchema } from "./organization.schema";
import { changeMembershipRoleSchema } from "./organization-membership.schema";
import { createOrganizationInvitationSchema } from "./organization-invitation.schema";

import {
  organizationParamsSchema,
  organizationMemberParamsSchema,
  organizationInvitationParamsSchema,
  acceptOrganizationInvitationSchema,
  transferOrganizationOwnershipSchema,
} from "./organization-http.schema";

export const createOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const data = createOrganizationSchema.parse(req.body);

    const result = await createOrganization(req.user!.id, data);

    return res.status(201).json({
      success: true,
      message: "Organization created successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const changeOrganizationMemberRoleController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId, userId } = organizationMemberParamsSchema.parse(
      req.params,
    );
    const data = changeMembershipRoleSchema.parse(req.body);

    const result = await changeOrganizationMemberRole(
      organizationId,
      req.user!.id,
      userId,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Organization member role updated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const removeOrganizationMemberController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId, userId } = organizationMemberParamsSchema.parse(
      req.params,
    );

    const result = await removeOrganizationMember(
      organizationId,
      req.user!.id,
      userId,
    );

    return res.status(200).json({
      success: true,
      message: "Organization member removed successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const leaveOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);

    const result = await leaveOrganization(organizationId, req.user!.id);

    return res.status(200).json({
      success: true,
      message: "You have left the organization successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const transferOrganizationOwnershipController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);
    const { targetUserId } = transferOrganizationOwnershipSchema.parse(
      req.body,
    );

    const result = await transferOrganizationOwnership(
      organizationId,
      req.user!.id,
      targetUserId,
    );

    return res.status(200).json({
      success: true,
      message: "Organization ownership transferred successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const createOrganizationInvitationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);
    const data = createOrganizationInvitationSchema.parse(req.body);

    const result = await createOrganizationInvitation(
      organizationId,
      req.user!.id,
      data,
    );

    return res.status(201).json({
      success: true,
      message: "Organization invitation created successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const acceptOrganizationInvitationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { token } = acceptOrganizationInvitationSchema.parse(req.body);

    const result = await acceptOrganizationInvitation(req.user!.id, token);

    return res.status(200).json({
      success: true,
      message: "Organization invitation accepted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const revokeOrganizationInvitationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId, invitationId } =
      organizationInvitationParamsSchema.parse(req.params);

    const result = await revokeOrganizationInvitation(
      organizationId,
      invitationId,
      req.user!.id,
    );

    return res.status(200).json({
      success: true,
      message: "Organization invitation revoked successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const archiveOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);

    const result = await archiveOrganization(organizationId, req.user!.id);

    return res.status(200).json({
      success: true,
      message: "Organization archived successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const restoreOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);

    const result = await restoreOrganization(organizationId, req.user!.id);

    return res.status(200).json({
      success: true,
      message: "Organization restored successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
