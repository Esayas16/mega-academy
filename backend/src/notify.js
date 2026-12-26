// Alerts the owner about a new help request. Uses the first provider configured.
async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Alert service returned ${response.status}`);
}

async function notifyOwner(request) {
  const { RESEND_API_KEY, SMTP_HOST, CONTACT_WEBHOOK_URL, OWNER_EMAIL, MAIL_FROM } = process.env;
  const subject = `Help request #${request.id}: ${request.subject}`.replace(/[\r\n]+/g, ' ');
  const body = [
    `From: ${request.student_name} (${request.contact})`,
    `Level: ${request.level}`,
    `Subject: ${request.subject}`,
    '',
    request.question,
    request.attachment_url ? `\nAttachment: ${request.attachment_url}` : '',
  ].join('\n');

  if (RESEND_API_KEY && OWNER_EMAIL && MAIL_FROM) {
    await postJson('https://api.resend.com/emails',
      { from: MAIL_FROM, to: [OWNER_EMAIL], subject, text: body },
      { Authorization: `Bearer ${RESEND_API_KEY}` });
  } else if (SMTP_HOST && OWNER_EMAIL && MAIL_FROM) {
    const nodemailer = require('nodemailer');
    const port = Number(process.env.SMTP_PORT || 587);
    await nodemailer.createTransport({
      host: SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 8000,
    }).sendMail({ from: MAIL_FROM, to: OWNER_EMAIL, subject, text: body });
  } else if (CONTACT_WEBHOOK_URL) {
    // "content" suits Discord, "text" suits Slack.
    const message = `${subject}\n${body}`.slice(0, 1900);
    await postJson(CONTACT_WEBHOOK_URL, { content: message, text: message, allowed_mentions: { parse: [] } });
  }
}

module.exports = { notifyOwner };
