import nodemailer from 'nodemailer';
import { config } from '../config.js';

export const mailConfigured = () => !!(config.smtp.host && config.smtp.from);

export async function sendMail(to: string, subject: string, text: string, html?: string) {
  if (!mailConfigured()) return false;
  const t = nodemailer.createTransport({
    host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  await t.sendMail({ from: config.smtp.from, to, subject, text, html });
  return true;
}
