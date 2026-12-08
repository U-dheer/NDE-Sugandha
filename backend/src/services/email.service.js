/**
 * Outbound email via nodemailer (SMTP).
 * Required env vars: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
 * Optional: SMTP_FROM (defaults to SMTP_USER), SMTP_SECURE (true for port 465)
 */

const nodemailer = require('nodemailer');
const { getBranding } = require('./branding.service');

function createTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    return null;
  }
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: parseInt(SMTP_PORT ?? '587', 10),
    secure: String(SMTP_SECURE).toLowerCase() === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
}

async function sendInvoiceEmail({ toEmail, toName, invoiceNumber, pdfBuffer }) {
  const transport = createTransport();
  if (!transport) {
    const err = new Error('Email is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS.');
    err.statusCode = 501;
    throw err;
  }

  const branding = await getBranding();
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const subject = `Invoice ${invoiceNumber} — ${branding.displayName}`;
  const html = `
    <p>Dear ${toName || 'Customer'},</p>
    <p>Please find your invoice <strong>${invoiceNumber}</strong> attached.</p>
    <p>Thank you for your business.</p>
    <p style="color:#888;font-size:12px;">${branding.legalName}${branding.address?.formatted ? `<br/>${branding.address.formatted}` : ''}</p>
  `;

  await transport.sendMail({
    from,
    to: `${toName || ''} <${toEmail}>`.trim(),
    subject,
    html,
    attachments: [
      {
        filename: `${invoiceNumber}.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf',
      },
    ],
  });
}

module.exports = { sendInvoiceEmail };
