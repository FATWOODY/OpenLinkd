import nodemailer from "nodemailer";

export function createMailer(cfg, log = console) {
  if (cfg.mailLogOnly) {
    return { enabled: true, async send(to, subject, text) { log.info?.(`[mail-log-only] to=${to} subject=${subject}\n${text}`) ?? console.log(to, subject, text); } };
  }
  if (!cfg.smtpUrl) return { enabled: false, async send() { throw new Error("email not configured"); } };
  const t = nodemailer.createTransport(cfg.smtpUrl);
  return { enabled: true, async send(to, subject, text) { await t.sendMail({ from: cfg.mailFrom, to, subject, text }); } };
}
