import { createTransport } from 'nodemailer';
import { dateWriter, DEFAULT_DATES, type DateSettings } from '../../dates.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Email');

export interface Mail {
	subject: string;
	heading: string;
	text: string;
	/** Shown in a box. */
	detail?: string;
	action: { label: string; href: string };
	/** What to do when the email is not expected. */
	footer: string;
	/** Who gets the reply. Without it, the address of the site. */
	replyTo?: string | undefined;
}

export interface Mailer {
	/** Never throws: an email that was not sent must not undo what it is about. */
	send(to: string, mail: Mail): Promise<boolean>;
}

/** `url` is `smtp://user:password@host:587` or `smtps://…:465`. */
export function createMailer(url: string, from: string): Mailer {
	const { protocol, hostname, port, username, password } = new URL(url);
	const secure = protocol === 'smtps:';
	const transport = createTransport({
		host: hostname,
		port: Number(port) || (secure ? 465 : 587),
		secure,
		// A password never goes over an open connection.
		requireTLS: !secure && username !== '',
		auth: username
			? { user: decodeURIComponent(username), pass: decodeURIComponent(password) }
			: undefined,
		connectionTimeout: 10_000,
		greetingTimeout: 10_000,
		socketTimeout: 15_000,
	});
	return {
		async send(to, mail) {
			try {
				await transport.sendMail({
					from,
					// An object, so that nothing in the address is read as a second one.
					to: { name: '', address: to },
					...(mail.replyTo && { replyTo: { name: '', address: mail.replyTo } }),
					subject: mail.subject,
					text: renderText(mail),
					html: renderHtml(mail),
				});
				return true;
			} catch (error) {
				// Only the codes: the message of the error can have the address in it.
				const { code, responseCode } = error as { code?: string; responseCode?: number };
				logError(`An email was not sent: ${code ?? 'unknown error'} ${responseCode ?? ''}`);
				return false;
			}
		},
	};
}

/** Undefined: the site sends no email. A half-made configuration stops the server. */
export function readMailer(
	{ SMTP_URL, SMTP_FROM }: Record<string, string | undefined>,
	origin: string | undefined,
): Mailer | undefined {
	if (!SMTP_URL) return undefined;
	const url = URL.parse(SMTP_URL);
	if (!url?.hostname || !['smtp:', 'smtps:'].includes(url.protocol)) {
		throw new Error('SMTP_URL must look like smtp://user:password@smtp.example.com:587');
	}
	if (!SMTP_FROM) throw new Error('SMTP_FROM must be set: the address that emails come from');
	// Otherwise the address in a link would come from the request, and a stranger could choose it.
	if (!origin) throw new Error('ORIGIN must be set to send emails with links to the site');
	return createMailer(SMTP_URL, SMTP_FROM);
}

export const invitationMail = (
	{ site, inviter, role }: { site: string; inviter: string; role: string },
	link: string,
	expires: string,
	dates: DateSettings = DEFAULT_DATES,
): Mail => ({
	subject: `You are invited to ${site}`,
	heading: `You are invited to ${site}`,
	text: `${inviter} invited you as ${role}. Set a password to start.`,
	detail: `Link expires ${dateWriter(dates).date(expires)}`,
	action: { label: 'Accept invitation', href: link },
	footer: 'If you did not expect this email, ignore it.',
});

export const passwordResetMail = (site: string, link: string): Mail => ({
	subject: `Reset your password for ${site}`,
	heading: 'Reset your password',
	text: `Someone asked to reset the password for your ${site} account.`,
	detail: 'Link expires in 1 hour',
	action: { label: 'Set new password', href: link },
	footer: 'If it was not you, ignore this email. Your password stays the same.',
});

export const reviewRequestMail = (
	entry: { requester: string; title: string; collection: string; note: string },
	link: string,
): Mail => ({
	subject: `“${entry.title}” is ready for review`,
	heading: `“${entry.title}” is ready for review`,
	text: `${entry.requester} sent an entry from ${entry.collection} for your review.`,
	detail: entry.note && `Note: ${entry.note}`,
	action: { label: 'Open entry', href: link },
	footer: `You get this because you can publish in ${entry.collection}.`,
});

/** One for the whole import, not one for each entry. */
export const importReviewMail = (
	{ requester, amount, collection }: { requester: string; amount: number; collection: string },
	link: string,
): Mail => ({
	subject: `${amount} imported entries are ready for review`,
	heading: `${amount} imported entries are ready for review`,
	text: `${requester} imported entries into ${collection} and sent them for your review.`,
	action: { label: 'Open entries', href: link },
	footer: `You get this because you can publish in ${collection}.`,
});

/** Says that there is one, not what is in it: mailboxes are no place for personal data. */
export const submissionMail = (
	{ form, page, submitted }: { form: string; page: string; submitted: string },
	subject: string,
	link: string,
	replyTo: string | undefined,
	dates: DateSettings = DEFAULT_DATES,
): Mail => ({
	subject,
	heading: `New submission in ${form}`,
	text: `Someone filled in ${form}${page && ` on ${page}`}. The answers are in the CMS, not in this email.`,
	detail: `Received ${dateWriter(dates).moment(submitted)} ${dates.timeZone.replaceAll('_', ' ')}`,
	action: { label: 'View submission', href: link },
	footer: 'You get this because your address is in the form recipients.',
	replyTo,
});

const renderText = ({ heading, text, detail, action, footer }: Mail) =>
	[heading, text, detail, `${action.label}:\n${action.href}`, footer].filter(Boolean).join('\n\n') +
	'\n';

const escape = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);

/** Mail programs know no CSS variables, so these are copies of the light theme in `theme.css`. */
const color = { primary: '#c0471a', text: '#0a0a0a', muted: '#737373', box: '#f5f5f5' };

/** Only inline styles and tables: other CSS does not survive in mail programs. */
function renderHtml({ heading, text, detail, action, footer }: Mail): string {
	const font = 'font-family:Urbanist,Arial,sans-serif;font-size:14px;line-height:20px';
	return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="color-scheme" content="light"><title>${escape(heading)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px"><tr>
<td style="padding:40px;${font};color:${color.text}">
<p style="margin:0 0 24px;font-size:20px;font-weight:600">Snaga <span style="font-size:12px;font-weight:400;color:${color.muted}">CMS</span></p>
<h1 style="margin:0 0 12px;font-size:24px;line-height:32px;font-weight:600">${escape(heading)}</h1>
<p style="margin:0 0 24px">${escape(text)}</p>
${detail ? `<p style="margin:0 0 24px;white-space:pre-line;padding:16px;background:${color.box}">${escape(detail)}</p>` : ''}
<p style="margin:0 0 24px"><a href="${escape(action.href)}" style="display:inline-block;padding:6px 10px;background:${color.primary};color:#ffffff;text-decoration:none;font-weight:500">${escape(action.label)}</a></p>
<p style="margin:0;color:${color.muted}">${escape(footer)}</p>
</td></tr></table>
</td></tr></table>
</body>
</html>
`;
}
