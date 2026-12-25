import { createHash } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addressOf, answerText, labelsOf, mainOf } from '../../submission-text.ts';
import { canSection, canSubmissions, type Access } from '../access/access.ts';
import { startOfPeriod } from '../dashboard/periods.ts';
import { findDates } from '../settings/branding.ts';
import { deliver, recipientsOf } from './deliveries.ts';
import { listDeletedForms, listForms, type Form } from './forms.ts';
import type { Mailer } from '../access/mail.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { toCsv } from './submissions-csv.ts';
import type { Delivery, Submission, Submissions } from './submissions.ts';
import type {
	DeliveryState,
	ErasePlan,
	PreparedExport,
	SubmissionList,
	SubmissionRow,
	SubmissionView,
} from './submissions-types.ts';

const SIZES = [10, 25, 50];
const filtersSchema = z.object({
	search: z.string().default(''),
	status: z.enum(['inbox', 'spam']).catch('inbox'),
	/** Days in the time zone of the project, today is one of them. */
	period: z.enum(['7', '30', '90', '']).catch(''),
});
type Filters = z.infer<typeof filtersSchema>;

const idsSchema = z.array(z.string()).min(1).max(1000);
const changeSchema = z.strictObject({
	action: z.enum(['spam', 'restore', 'delete']),
	ids: idsSchema,
});
const exportSchema = z.union([
	z.strictObject({ ids: idsSchema }),
	z.strictObject({ filters: filtersSchema }),
]);
const eraseSchema = z.strictObject({ seen: z.string() });

function deliveryOf(deliveries: readonly Delivery[]): DeliveryState {
	const has = (state: Delivery['status']) => deliveries.some(({ status }) => status === state);
	if (has('waiting')) return 'waiting';
	if (has('failed')) return 'failed';
	return deliveries.length > 0 ? 'sent' : 'none';
}

/**
 * Answers `/admin/api/forms/<handle>/submissions…`. The right to read submissions is already
 * checked, the rights to moderate and to export are not.
 */
export async function handleSubmissionsApi(
	root: string,
	form: Form,
	access: Access,
	store: Submissions,
	userId: string,
	request: Request,
	parts: string[],
	mailer: Mailer | undefined,
): Promise<Response> {
	const { method } = request;
	const [id, action, ...rest] = parts;
	if (rest.length > 0) return notFound();
	const mayModerate = canSubmissions(access, 'moderate');
	const mayExport = canSubmissions(access, 'export');
	const labels = labelsOf(form.fields);
	const columns = mainOf(form.fields);
	const { timeZone } = await findDates(root);

	function toRow({
		id,
		number,
		submitted,
		erased,
		answers,
		deliveries,
	}: Submission): SubmissionRow {
		const textOf = (field: { id: string } | undefined) => {
			const answer = field && answers.find((one) => one.id === field.id);
			return answer && answerText(answer, labels);
		};
		// The form may have had other fields then.
		const name = textOf(columns.name) ?? textOf(mainOf(answers).name) ?? `Submission ${number}`;
		const subject = textOf(columns.subject);
		return { id, number, name, subject, submitted, erased, delivery: deliveryOf(deliveries) };
	}
	function find({ search, status, period }: Filters) {
		const all = store.list(form.id, status === 'spam' ? 'spam' : 'new');
		const since = period && startOfPeriod(Number(period), timeZone);
		const words = search.trim().toLowerCase();
		const found = all.filter(
			({ submitted, answers }) =>
				submitted >= since &&
				(!words ||
					answers.some((answer) => answerText(answer, labels).toLowerCase().includes(words))),
		);
		return { all, found };
	}

	if (id === undefined) {
		if (method !== 'GET') return notFound();
		const params = Object.fromEntries(new URL(request.url).searchParams);
		const { all, found } = find(filtersSchema.parse(params));
		const size = SIZES.find((one) => String(one) === params.size) ?? SIZES[0]!;
		const pages = Math.max(1, Math.ceil(found.length / size));
		const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.page)) || 1));
		return json({
			form: { handle: form.handle, title: form.title, fields: form.fields.length },
			mayManage: canSection(access, 'forms', 'manage'),
			rows: found.slice((page - 1) * size, page * size).map(toRow),
			columns: {
				name: columns.name && String(columns.name.label || columns.name.handle),
				subject: columns.subject && String(columns.subject.label || columns.subject.handle),
			},
			total: found.length,
			all: all.length,
			page,
			pages,
			size,
			mayModerate,
			mayExport,
		} satisfies SubmissionList);
	}

	if (id === 'change' && action === undefined) {
		if (method !== 'POST') return notFound();
		if (!mayModerate) return forbidden();
		const body = await readBody(request, changeSchema);
		if (body.response) return body.response;
		const { action, ids } = body.data;
		const changed =
			action === 'delete'
				? store.remove(form.id, ids)
				: store.mark(form.id, ids, action === 'spam' ? 'spam' : 'new');
		return json({ changed });
	}

	if (id === 'export') {
		if (!mayExport) return forbidden();
		if (action === undefined) {
			if (method !== 'POST') return notFound();
			const body = await readBody(request, exportSchema);
			if (body.response) return body.response;
			const ids =
				'ids' in body.data
					? [...new Set(body.data.ids)]
					: find(body.data.filters).found.map(({ id }) => id);
			const key = store.prepare(form.id, userId, ids);
			return json({ key, total: ids.length } satisfies PreparedExport, { status: 201 });
		}
		if (method !== 'GET') return notFound();
		// The right was checked again above: this is another request.
		const ids = store.exported(form.id, userId, action);
		if (!ids) return apiError(410, 'expired', 'This export is no longer ready. Start it again.');
		const submissions = ids.flatMap((id) => store.get(form.id, id) ?? []);
		if (submissions.length !== ids.length) {
			return apiError(
				409,
				'changed',
				'Some submissions were deleted meanwhile. Export them again.',
			);
		}
		return new Response(toCsv(form.fields, labels, submissions), {
			headers: {
				'content-type': 'text/csv; charset=utf-8',
				'content-disposition': `attachment; filename="${form.handle}-submissions.csv"`,
				'cache-control': 'no-store',
			},
		});
	}

	const submission = store.get(form.id, id);
	if (!submission) return notFound();
	const email = addressOf(submission.answers);
	if (action === undefined) {
		if (method !== 'GET') return notFound();
		const { status, locale, page, answers, deliveries } = submission;
		const seesAddresses = canSection(access, 'forms', 'manage');
		const lettersWith = (state: Delivery['status']) =>
			deliveries.filter(({ status }) => status === state).map(({ recipient }) => recipient);
		const [sentTo, failedFor] = [lettersWith('sent'), lettersWith('failed')];
		const known = new Set(form.fields.map(({ id }) => id));
		return json({
			...toRow(submission),
			form: { handle: form.handle, title: form.title },
			status,
			locale,
			page,
			about: columns.subject?.id,
			email,
			answers: answers.map((answer) => ({
				id: answer.id,
				type: answer.type,
				label: answer.label,
				text: answerText(answer, labels),
				removed: !known.has(answer.id),
			})),
			letters: {
				sent: sentTo.length,
				failed: failedFor.length,
				sentTo: seesAddresses ? sentTo : undefined,
				failedFor: seesAddresses ? failedFor : undefined,
			},
			mayModerate,
			mayExport,
		} satisfies SubmissionView);
	}
	if (action === 'retry') {
		if (method !== 'POST') return notFound();
		if (!mayModerate) return forbidden();
		// Those who were taken off the list meanwhile must not hear about it any more.
		const current = recipientsOf(form, submission.status);
		const failed = submission.deliveries
			.filter(({ status, recipient }) => status === 'failed' && current.includes(recipient))
			.map(({ recipient }) => recipient);
		if (failed.length === 0) {
			return apiError(
				409,
				'nobody',
				'Nobody is left to send it to. Check the settings of the form.',
			);
		}
		if (!mailer) {
			const message = 'Mail unavailable. Ask your administrator to configure delivery.';
			return apiError(409, 'mail-off', message);
		}
		// Right away, so that a second click finds nothing to send.
		store.setDelivery(form.id, id, failed, 'waiting');
		const dates = await findDates(root);
		await deliver(store, mailer, form, id, failed, new URL(request.url).origin, dates);
		const { deliveries = [] } = store.get(form.id, id) ?? {};
		return json({ delivery: deliveryOf(deliveries) });
	}
	if (action !== 'erase' || (method !== 'GET' && method !== 'POST')) return notFound();
	if (!mayModerate) return forbidden();
	const body = method === 'POST' ? await readBody(request, eraseSchema) : undefined;
	if (body?.response) return body.response;
	const titles = new Map(
		[...(await listForms(root)), ...(await listDeletedForms(root))].map(({ id, title }) => [
			id,
			title,
		]),
	);
	// Nothing below waits: what is counted is what gets erased.
	const doomed = email === undefined ? [submission] : store.withAddress(email);
	const ids = doomed.map(({ id }) => id);
	const seen = createHash('sha256').update(ids.join()).digest('hex');
	if (!body) {
		const forms = [...new Set(doomed.map(({ form }) => titles.get(form) ?? 'A deleted form'))];
		return json({ email, total: ids.length, forms, seen } satisfies ErasePlan);
	}
	if (body.data.seen !== seen) {
		return apiError(409, 'changed', 'There are other submissions now. Look at the list again.');
	}
	return json({ erased: store.erase(ids) });
}
