import type { Prisma } from "../../generated/prisma/client";
import type { AuditEventType } from "./audit-events";

type TransactionClient = Prisma.TransactionClient;

export type CreateAuditLogInput = {
  organizationId: string;
  actorUserId?: string | null;
  actorNameSnapshot?: string | null;
  subjectUserId?: string | null;
  subjectFirstNameSnapshot?: string | null;
  subjectLastNameSnapshot?: string | null;
  eventType: AuditEventType;
  previousRole?: Prisma.OrganizationAuditLogCreateInput["previousRole"];
  newRole?: Prisma.OrganizationAuditLogCreateInput["newRole"];
  details?: Prisma.InputJsonValue;
};

/**
 * Creates an organization audit record within an existing transaction.
 *
 * The caller is responsible for supplying the correct actor,
 * subject and event information.
 *
 * Audit creation participates in the caller's transaction:
 * if that transaction rolls back, this audit record also rolls back.
 */
export const createOrganizationAuditLog = async (
  tx: TransactionClient,
  data: CreateAuditLogInput,
) => {
  return tx.organizationAuditLog.create({
    data: {
      organizationId: data.organizationId,
      actorUserId: data.actorUserId ?? null,
      actorNameSnapshot: data.actorNameSnapshot ?? null,
      subjectUserId: data.subjectUserId ?? null,
      subjectFirstNameSnapshot: data.subjectFirstNameSnapshot ?? null,
      subjectLastNameSnapshot: data.subjectLastNameSnapshot ?? null,
      eventType: data.eventType,
      previousRole: data.previousRole ?? null,
      newRole: data.newRole ?? null,
      details: data.details,
    },
    select: {
      id: true,
      organizationId: true,
      eventType: true,
      createdAt: true,
    },
  });
};
