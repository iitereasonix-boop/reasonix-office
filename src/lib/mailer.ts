import nodemailer from "nodemailer";
import { unseal } from "@/lib/crypto";

export type MailConfig = { mailHost: string | null; mailPort: number | null; mailUser: string | null; mailPassword: string | null };

export const isMailConfigured = (config: MailConfig) => Boolean(config.mailHost && config.mailPort && config.mailUser && config.mailPassword);

/**
 * The office mailbox over SMTP. EMAIL_TRANSPORT=json builds the message without sending it, for
 * the end-to-end tests, which then read exactly what the recipient would have received.
 */
export function mailTransport(config: MailConfig) {
  if (process.env.EMAIL_TRANSPORT === "json") return nodemailer.createTransport({ jsonTransport: true });
  return nodemailer.createTransport({
    host: config.mailHost ?? undefined,
    port: config.mailPort ?? 587,
    secure: config.mailPort === 465,
    requireTLS: config.mailPort !== 465,
    auth: { user: config.mailUser ?? "", pass: unseal(config.mailPassword) ?? "" },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

export const testMode = () => process.env.EMAIL_TRANSPORT === "json";

/** Logs in to the server without sending anything; always passes in the test transport. */
export async function verifyMail(config: MailConfig) {
  if (testMode()) return;
  await mailTransport(config).verify();
}
