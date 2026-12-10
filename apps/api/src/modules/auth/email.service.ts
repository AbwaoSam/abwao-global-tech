import { Resend } from "resend";
import logger from "../../config/logger";

export const sendVerificationEmail = async (
  recipient: string,
  verificationUrl: string,
): Promise<void> => {
  const apiKey = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM;

  if (!apiKey || !sender) {
    throw new Error("Email service configuration is missing");
  }

  const resend = new Resend(apiKey);

  const { error } = await resend.emails.send({
    from: sender,
    to: recipient,
    subject: "Verify your AGTE account",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
        <h2>Welcome to Abwao Global Tech Enterprise!</h2>

        <p>Thank you for creating an AGTE account.</p>

        <p>Please verify your email address by clicking the button below:</p>

        <a
          href="${verificationUrl}"
          style="
            display: inline-block;
            padding: 12px 24px;
            background-color: #2563eb;
            color: #ffffff;
            text-decoration: none;
            border-radius: 6px;
          "
        >
          Verify Email Address
        </a>

        <p>This verification link will expire in 24 hours.</p>

        <p>If you did not create an AGTE account, you can ignore this email.</p>

        <p>Regards,<br />AGTE Team</p>
      </div>
    `,
    text: `
Welcome to Abwao Global Tech Enterprise!

Please verify your email address using this link:

${verificationUrl}

This verification link will expire in 24 hours.

If you did not create an AGTE account, you can ignore this email.

AGTE Team
    `,
  });

  if (error) {
    logger.error({ error: error.message }, "Failed to send verification email");

    throw new Error("Failed to send verification email");
  }

  logger.info("Verification email sent successfully");
};

export const sendPasswordResetEmail = async (
  recipient: string,
  resetUrl: string,
): Promise<void> => {
  const apiKey = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM;

  if (!apiKey || !sender) {
    throw new Error("Email service configuration is missing");
  }

  const resend = new Resend(apiKey);

  const { error } = await resend.emails.send({
    from: sender,
    to: recipient,
    subject: "Reset your AGTE password",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
        <h2>Password Reset Request</h2>

        <p>We received a request to reset your AGTE account password.</p>

        <p>Click the button below to choose a new password:</p>

        <a
          href="${resetUrl}"
          style="
            display: inline-block;
            padding: 12px 24px;
            background-color: #2563eb;
            color: #ffffff;
            text-decoration: none;
            border-radius: 6px;
          "
        >
          Reset Password
        </a>

        <p>This password reset link will expire in 1 hour.</p>

        <p>If you did not request a password reset, you can ignore this email.
        Your current password will remain unchanged.</p>

        <p>Regards,<br />AGTE Team</p>
      </div>
    `,
    text: `
We received a request to reset your AGTE account password.

Use the following link to choose a new password:

${resetUrl}

This password reset link will expire in 1 hour.

If you did not request a password reset, you can ignore this email.
Your current password will remain unchanged.

AGTE Team
    `,
  });

  if (error) {
    logger.error(
      { error: error.message },
      "Failed to send password reset email",
    );

    throw new Error("Failed to send password reset email");
  }

  logger.info("Password reset email sent successfully");
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character]!;
  });

export const sendOrganizationInvitationEmail = async (
  recipient: string,
  invitationUrl: string,
  organizationName: string,
  role: "ADMIN" | "MEMBER",
): Promise<void> => {
  const apiKey = process.env.RESEND_API_KEY;
  const sender = process.env.EMAIL_FROM;

  if (!apiKey || !sender) {
    throw new Error("Email service configuration is missing");
  }

  const resend = new Resend(apiKey);
  const safeOrganizationName = escapeHtml(organizationName);

  const { error } = await resend.emails.send({
    from: sender,
    to: recipient,
    subject: `Invitation to join ${organizationName} on AGTE`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
        <h2>You've been invited to join AGTE!</h2>

        <p>You have been invited to join
        <strong>${safeOrganizationName}</strong>.</p>

        <p>Your assigned role will be <strong>${role}</strong>.</p>

        <p>Click below to review and accept the invitation:</p>

        <a
          href="${invitationUrl}"
          style="
            display: inline-block;
            padding: 12px 24px;
            background-color: #2563eb;
            color: #ffffff;
            text-decoration: none;
            border-radius: 6px;
          "
        >
          View Invitation
        </a>

        <p>This invitation expires in 7 days.</p>

        <p>If you were not expecting this invitation, you can ignore this email.</p>

        <p>Regards,<br />AGTE Team</p>
      </div>
    `,
    text: `
You've been invited to join ${organizationName} on AGTE.

Your assigned role will be ${role}.

Review and accept the invitation using this link:

${invitationUrl}

This invitation expires in 7 days.

If you were not expecting this invitation, you can ignore this email.

AGTE Team
    `,
  });

  if (error) {
    logger.error(
      { error: error.message },
      "Failed to send organization invitation email",
    );

    throw new Error("Failed to send organization invitation email");
  }

  logger.info("Organization invitation email sent successfully");
};
