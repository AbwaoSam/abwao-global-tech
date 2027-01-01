import { createHash } from "node:crypto";

import type {
  Organization,
  OrganizationDeletionRequest,
  Prisma,
} from "../../generated/prisma/client";

const RETENTION_POLICY_VERSION = "AGTE-ORG-RETENTION-1.0";

export interface DeletedDataSummary {
  membershipsDeleted: number;
  invitationsDeleted: number;
  deletedOperationalData: {
    memberships: number;
    invitations: number;
  };
  retainedRecords: string[];
  organizationRecordRetainedAsTombstone: boolean;
}

interface CertificateResult {
  certificateId: string;
  certificateNumber: string;
  certificateHash: string;
}

export async function issueOrganizationDeletionCertificate(
  tx: Prisma.TransactionClient,
  organization: Pick<Organization, "id" | "name" | "createdAt">,
  request: Pick<
    OrganizationDeletionRequest,
    "id" | "requestedAt" | "confirmedAt" | "scheduledDeletionAt"
  >,
  completedAt: Date,
  deletedDataSummary: DeletedDataSummary,
): Promise<CertificateResult> {
  if (!request.confirmedAt || !request.scheduledDeletionAt) {
    throw new Error(
      "Cannot issue a deletion certificate without confirmation and scheduling timestamps",
    );
  }

  const certificateNumber = `AGTE-ODC-${completedAt.getUTCFullYear()}-${request.id.toUpperCase()}`;

  const jsonSummary: Prisma.InputJsonObject = {
    membershipsDeleted: deletedDataSummary.membershipsDeleted,
    invitationsDeleted: deletedDataSummary.invitationsDeleted,
    deletedOperationalData: {
      memberships: deletedDataSummary.deletedOperationalData.memberships,
      invitations: deletedDataSummary.deletedOperationalData.invitations,
    },
    retainedRecords: deletedDataSummary.retainedRecords,
    organizationRecordRetainedAsTombstone:
      deletedDataSummary.organizationRecordRetainedAsTombstone,
  };

  const certificatePayload = {
    certificateNumber,
    deletionRequestId: request.id,
    organizationId: organization.id,
    organizationNameSnapshot: organization.name,
    organizationCreatedAt: organization.createdAt.toISOString(),
    requestedAt: request.requestedAt.toISOString(),
    confirmedAt: request.confirmedAt.toISOString(),
    scheduledDeletionAt: request.scheduledDeletionAt.toISOString(),
    completedAt: completedAt.toISOString(),
    retentionPolicyVersion: RETENTION_POLICY_VERSION,
    deletedDataSummary: jsonSummary,
  };

  const certificateHash = createHash("sha256")
    .update(JSON.stringify(certificatePayload))
    .digest("hex");

  const certificate = await tx.organizationDeletionCertificate.create({
    data: {
      ...certificatePayload,
      deletedDataSummary: jsonSummary,
      certificateHash,
    },
    select: {
      id: true,
      certificateNumber: true,
      certificateHash: true,
    },
  });

  await tx.organizationDeletionRequest.update({
    where: {
      id: request.id,
    },
    data: {
      certificateId: certificate.id,
    },
  });

  return {
    certificateId: certificate.id,
    certificateNumber: certificate.certificateNumber,
    certificateHash: certificate.certificateHash,
  };
}
