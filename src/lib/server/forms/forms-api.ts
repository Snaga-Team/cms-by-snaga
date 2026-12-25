import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { newSettings } from '../../form-fields.ts';
import { canSection, canSubmissions } from '../access/access.ts';
import { KeyTakenError } from '../content/deleted.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import {
	checkAnswers,
	checkForm,
	createForm,
	deleteForm,
	eraseForm,
	fieldsSchema,
	FormChangedError,
	formHandle,
	FormNotFoundError,
	formTitle,
	listDeletedForms,
	listForms,
	requireForm,
	restoreForm,
	saveForm,
	settingsSchema,
	type Form,
} from './forms.ts';
import type { Mailer } from '../access/mail.ts';
import { toForm } from '../assets/references.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import { handleSubmissionsApi } from './submissions-api.ts';
import type { Submissions } from './submissions.ts';
import type { DeletedThings } from '../taxonomies/taxonomies-types.ts';
import { describeUses, reviewUses, UsesChangedError, type Uses } from '../assets/uses.ts';
import type { FormCheck, FormList, FormRow, FormView, Shortened } from './forms-types.ts';

const createSchema = z.strictObject({
	title: formTitle,
	handle: formHandle,
	copyOf: z.string().optional(),
});
const saveSchema = z.strictObject({
	title: formTitle,
	handle: formHandle,
	fields: fieldsSchema,
	settings: settingsSchema,
	seen: z.string(),
	/** How many submissions the person agreed to delete by shorter periods. */
	deletes: z.number().optional(),
});
const checkSchema = z.strictObject({
	fields: fieldsSchema,
	values: z.record(z.string(), z.unknown()).optional(),
});
const deleteSchema = z.strictObject({ seen: z.string() });

/** Submissions would be deleted, and the person has not seen how many. */
class DeletesError extends Error {
	override name = 'DeletesError';
	shortened: Shortened;
	constructor(shortened: Shortened) {
		super('Shorter periods delete submissions');
		this.shortened = shortened;
	}
}

function formsError(error: unknown): Response {
	if (error instanceof FormNotFoundError) return notFound();
	if (error instanceof InvalidFieldsError) {
		return apiError(422, 'invalid', 'Check the highlighted fields', { errors: error.errors });
	}
	if (error instanceof FormChangedError) return apiError(409, 'conflict', error.message);
	if (error instanceof DeletesError) {
		return apiError(409, 'deletes', 'Some submissions are older than the new period.', {
			shortened: error.shortened,
		});
	}
	if (error instanceof UsesChangedError) {
		return apiError(409, 'uses-changed', 'Something changed after you looked. Look at it again.');
	}
	if (error instanceof KeyTakenError) {
		return apiError(409, 'key-taken', `${error.message}. Delete one of the two first.`);
	}
	return diskError(error);
}

/**
 * Answers `/admin/api/forms…`. The session is already checked, the rights are not. What people
 * sent through the forms has rights of its own and is in `submissions-api.ts`.
 */
export async function handleFormsApi({
	project: { root },
	access,
	auth: people,
	userId,
	request,
	path,
	mailer,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path'> & {
	auth: Pick<People, 'account'> & { submissions: Submissions };
	mailer?: Mailer;
}): Promise<Response> {
	if (!canSection(access, 'forms', 'view')) return notFound();
	const mayManage = canSection(access, 'forms', 'manage');
	const { method } = request;
	const seesSubmissions = canSubmissions(access, 'view');
	const [, handle, area, action, ...rest] = path.split('/');
	if (rest.length > 0 && area !== 'submissions') return notFound();

	const describe = ({ id, handle, title, fields, settings, version }: Form): FormView => ({
		id,
		handle,
		title,
		fields,
		settings: mayManage ? settings : undefined,
		seen: version,
		mayManage,
		submissions: seesSubmissions ? (people.submissions.totals().get(id)?.total ?? 0) : undefined,
		oldest: seesSubmissions
			? {
					new: people.submissions.oldest(id, 'new'),
					spam: people.submissions.oldest(id, 'spam'),
				}
			: undefined,
		sendsEmail: mailer !== undefined,
	});
	const usesOf = async ({ id, version }: Form): Promise<Uses> =>
		describeUses(root, await reviewUses(root, access, toForm(id), version));

	try {
		if (handle === undefined) {
			if (method === 'GET') {
				const totals = seesSubmissions ? people.submissions.totals() : undefined;
				const rows = (await listForms(root)).map(
					({ id, handle, title, fields, settings: { notifications } }): FormRow => ({
						handle,
						title,
						fields: fields.length,
						recipients: !mayManage
							? undefined
							: notifications.enabled
								? notifications.recipients
								: [],
						submissions: totals && (totals.get(id)?.total ?? 0),
						last: totals?.get(id)?.last,
					}),
				);
				return json({ rows, mayManage, seesSubmissions } satisfies FormList);
			}
			if (method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, createSchema);
			if (body.response) return body.response;
			await createForm(root, body.data);
			return json({ handle: body.data.handle }, { status: 201 });
		}

		if (handle === 'deleted') {
			// `forms/deleted/<handle>/restore`: here `area` is the handle.
			if (area === undefined) {
				if (method !== 'GET') return notFound();
				const rows = (await listDeletedForms(root)).map((form) => ({
					name: form.handle,
					title: form.title,
					by: (form.by && people.account(form.by)?.name) ?? 'A deleted user',
					deleted: form.deletedAt,
					expires: form.expires,
				}));
				return json({ title: 'Forms', rows, mayManage } satisfies DeletedThings);
			}
			const isRestore = action === 'restore' && method === 'POST';
			if (!isRestore && !(action === undefined && method === 'DELETE')) return notFound();
			if (!mayManage) return forbidden();
			if (isRestore) await restoreForm(root, area);
			else await eraseForm(root, area, people.submissions.forget);
			return json({ handle: area });
		}

		if (area === 'submissions') {
			if (!seesSubmissions) return notFound();
			const form = await requireForm(root, handle);
			const parts = path.split('/').slice(3);
			return await handleSubmissionsApi(
				root,
				form,
				access,
				people.submissions,
				userId,
				request,
				parts,
				mailer,
			);
		}
		if (action !== undefined) return notFound();
		const form = await requireForm(root, handle);
		if (area === 'usage' && method === 'GET') return json(await usesOf(form));
		if (area === 'check' && method === 'POST') {
			const body = await readBody(request, checkSchema);
			if (body.response) return body.response;
			const { fields, values } = body.data;
			const errors = checkForm({
				fields,
				settings: newSettings(),
			});
			const valueErrors = errors.length === 0 && values ? checkAnswers(fields, values) : [];
			return json({ errors, valueErrors } satisfies FormCheck);
		}
		if (area !== undefined) return notFound();
		if (method === 'GET') return json(describe(form));
		if (method !== 'PUT' && method !== 'DELETE') return notFound();
		if (!mayManage) return forbidden();
		if (method === 'PUT') {
			const body = await readBody(request, saveSchema);
			if (body.response) return body.response;
			const { seen, deletes = 0, ...next } = body.data;
			const isShorter = (before = Infinity, after = Infinity) => after < before;
			let expires = false;
			const saved = await saveForm(root, handle, next, seen, ({ id, settings }) => {
				if (next.settings.notifications.enabled && !settings.notifications.enabled && !mailer) {
					const message = 'Mail unavailable. Ask your administrator to configure delivery.';
					throw new InvalidFieldsError([{ handle: 'settings.notifications.enabled', message }]);
				}
				const [before, after] = [settings.retention, next.settings.retention];
				const outdated = people.submissions.outdated(id, next.settings);
				const shortened: Shortened = {
					new: isShorter(before.submissions_months, after.submissions_months)
						? outdated.new
						: undefined,
					spam: isShorter(before.spam_days, after.spam_days) ? outdated.spam : undefined,
				};
				const total = (shortened.new?.older ?? 0) + (shortened.spam?.older ?? 0);
				// More than were shown: they cannot come back, so the person looks again.
				if (total > deletes) throw new DeletesError(shortened);
				expires = total > 0;
			});
			if (expires) people.submissions.expire(saved.id, saved.settings);
			return json(describe(saved));
		}
		const body = await readBody(request, deleteSchema);
		if (body.response) return body.response;
		await deleteForm(root, handle, userId, async (now) => {
			if ((await usesOf(now)).seen !== body.data.seen) {
				throw new UsesChangedError('Something else uses the form now');
			}
		});
		return json({ handle });
	} catch (error) {
		return formsError(error);
	}
}
