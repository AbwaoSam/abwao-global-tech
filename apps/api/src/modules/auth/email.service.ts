
import { Resend } from "resend";
import logger from "../../config/logger";

export const sendVerificationEmail = async (
  recipient: string,
  verificationUrl: string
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
    logger.error(
      { error: error.message },
      "Failed to send verification email"
    );

    throw new Error("Failed to send verification email");
  }

  logger.info("Verification email sent successfully");
};
