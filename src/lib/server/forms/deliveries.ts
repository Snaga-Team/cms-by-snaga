import type { DateSettings } from '../../dates.ts';
import { fillSubject } from '../../form-fields.ts';
import type { Form } from './forms.ts';
import { submissionMail, type Mailer } from '../access/mail.ts';
import type { Submissions } from './submissions.ts';
import { errorLog, note } from '../log.ts';

const logError = errorLog('Forms');

export type DeliveryStore = Pick<Submissions, 'get' | 'setDelivery'>;

/** Nobody gets a letter about spam. */
export const recipientsOf = (
	{ settings: { notifications } }: Pick<Form, 'settings'>,
	status: 'new' | 'spam',
): string[] => (notifications.enabled && status === 'new' ? notifications.recipients : []);

/**
 * Sends the letters about a submission that is already saved, and keeps how each one ended. One
 * letter for each person: a wrong address does not stop the others, and nobody sees who else gets
 * it. Never throws. `origin` is the address of the admin.
 */
export async function deliver(
	store: DeliveryStore,
	mailer: Mailer | undefined,
	form: Pick<Form, 'id' | 'handle' | 'title' | 'settings'>,
	id: string,
	recipients: readonly string[],
	origin: string,
	dates: DateSettings,
): Promise<void> {
	const submission = store.get(form.id, id);
	if (!submission || recipients.length === 0) return;
	const { number, page, submitted, answers } = submission;
	const { subject, reply_to } = form.settings.notifications;
	const reply = answers.find((one) => one.id === reply_to && one.type === 'email')?.value;
	const mail = submissionMail(
		{ form: form.title, page, submitted },
		fillSubject(subject, { form: form.title, number: String(number) }),
		`${origin}/admin/forms/${form.handle}/submissions/${id}`,
		typeof reply === 'string' ? reply : undefined,
		dates,
	);
	await Promise.all(
		recipients.map(async (recipient) => {
			const isSent = (await mailer?.send(recipient, mail)) ?? false;
			if (!isSent) {
				note('warning', form.title, `A notification about submission ${number} was not sent`);
			}
			try {
				store.setDelivery(form.id, id, [recipient], isSent ? 'sent' : 'failed');
			} catch (error) {
				// The server is stopping, and the database is closed already.
				logError(error);
			}
		}),
	);
}
