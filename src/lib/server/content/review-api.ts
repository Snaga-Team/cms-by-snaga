import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { can, readAccess } from '../access/access.ts';
import type { Access, Account } from '../access/access-types.ts';
import type { Auth } from '../access/auth.ts';
import { readEntry } from './entry-files.ts';
import type { Entry, EntryRef, Project } from './entry-types.ts';
import { inWriteQueue } from '../storage/files.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { withoutBases } from './translations.ts';
import { errorLog } from '../log.ts';
import type { ReviewView, Reviewer } from './review-types.ts';

const logError = errorLog('Reviews');

export type People = Pick<
	Auth,
	'users' | 'account' | 'reviews' | 'notifications' | 'copies' | 'shares'
>;

/** A deleted entry leaves nothing behind: another one can get the same file name one day. */
export function forgetEntry(people: People, ref: EntryRef): void {
	people.reviews.remove(ref);
	people.copies.remove(ref);
	people.shares.remove(ref);
	people.notifications.remove(ref);
}

const seenSchema = z.strictObject({ live: z.string().optional(), draft: z.string().optional() });
const note = z.string().trim().max(1000, 'Use at most 1000 characters').default('');
const requestSchema = z.strictObject({
	locale: z.string(),
	seen: seenSchema,
	reviewer: z.string(),
	note,
});
const refreshSchema = z.strictObject({ locale: z.string(), seen: seenSchema, id: z.string() });
const withdrawSchema = z.strictObject({ locale: z.string(), id: z.string() });
const decideSchema = z.strictObject({
	locale: z.string(),
	id: z.string(),
	decision: z.enum(['approved', 'changes']),
	feedback: note,
});

/** Undefined for a person who cannot publish here now. The role is read again every time. */
export async function publisherAccess(
	root: string,
	account: Account | undefined,
	{ collection, locale }: Omit<EntryRef, 'key'>,
): Promise<Access | undefined> {
	if (!account || account.disabled) return undefined;
	try {
		const access = await readAccess(root, account);
		return can(access, 'publish', collection, locale) ? access : undefined;
	} catch (error) {
		// A broken role of one person must not stop the others. It gives no rights.
		logError(error);
		return undefined;
	}
}

export async function listReviewers(
	root: string,
	people: People,
	ref: Omit<EntryRef, 'key'>,
	userId: string,
): Promise<Reviewer[]> {
	const found: { id: string; name: string; role: string }[] = [];
	for (const account of people.users()) {
		if (account.id === userId) continue;
		const access = await publisherAccess(root, account, ref);
		if (!access) continue;
		const role = access.admin ? 'Admin' : access.roles.map(({ title }) => title).join(', ');
		found.push({ id: account.id, name: account.name, role });
	}
	return found.map(({ id, name, role }) => ({
		id,
		// The email of another person is not for everyone, so the role tells namesakes apart.
		label: found.filter((other) => other.name === name).length > 1 ? `${name} · ${role}` : name,
	}));
}

/** Publishing has served the review. Later edits need a new one. */
export function endReview(people: People, ref: EntryRef, userId: string): void {
	const requester = people.reviews.get(ref)?.requester;
	people.reviews.remove(ref);
	people.notifications.endRequest(ref);
	people.notifications.add(ref, 'published', requester, userId);
}

/** What a person who may see the entry sees of its review. */
export async function viewReview(
	root: string,
	people: People,
	ref: EntryRef,
	userId: string,
): Promise<ReviewView | undefined> {
	const review = people.reviews.get(ref);
	if (!review) return undefined;
	const { id, status, version, data, feedback, requested } = review;
	const reviewer = people.account(review.reviewer);
	const reviewerCanDecide = (await publisherAccess(root, reviewer, ref)) !== undefined;
	return {
		id,
		status,
		version,
		data: withoutBases(data),
		reviewer: reviewer?.name ?? 'A deleted user',
		reviewerCanDecide,
		requester: review.requester && people.account(review.requester)?.name,
		note: review.note,
		feedback,
		requested,
		may: {
			decide: status === 'pending' && review.reviewer === userId && reviewerCanDecide,
			withdraw: status === 'pending' && review.requester === userId,
		},
	};
}

/**
 * Answers the review actions of one entry. Undefined when `action` is not one of them. `refuse`
 * answers for a missing right, and hides what the person may not see.
 */
export async function handleReviewApi(
	project: Project,
	people: People,
	access: Access,
	request: Request,
	target: Omit<EntryRef, 'locale'>,
	action: string,
	query: URLSearchParams,
	userId: string,
	refuse: (action: 'view' | 'edit' | 'publish', locale: string) => Response | undefined,
	mailReviewer: (reviewer: Account, entry: Entry, note: string) => void,
): Promise<Response | undefined> {
	const { root } = project;
	const { reviews, notifications } = people;
	const { method } = request;
	const answer = async (ref: EntryRef) =>
		json({ review: await viewReview(root, people, ref, userId) });
	const changed = async (ref: EntryRef, message: string) =>
		apiError(409, 'review-changed', message, {
			review: await viewReview(root, people, ref, userId),
		});
	const OUTDATED = 'The review changed after you opened the entry';

	/** The saved draft, if it is still the one the person had open. */
	async function draftOf(ref: EntryRef, seen: z.infer<typeof seenSchema>) {
		const entry = await readEntry(project, ref);
		if (!entry) return { response: notFound() };
		if (entry.live?.version !== seen.live || entry.draft?.version !== seen.draft) {
			const message = 'The entry changed after you opened it. Reload the page and try again.';
			return { response: apiError(409, 'entry-changed', message) };
		}
		if (!entry.draft) {
			return { response: apiError(422, 'no-draft', 'There are no changes to review') };
		}
		return { entry, draft: entry.draft };
	}

	if (action === 'reviewers' && method === 'GET') {
		const ref = { ...target, locale: query.get('locale') ?? '' };
		return (
			refuse('edit', ref.locale) ??
			((await readEntry(project, ref))
				? json(await listReviewers(root, people, ref, userId))
				: notFound())
		);
	}
	if (method !== 'POST') return undefined;

	if (action === 'request-review') {
		const body = await readBody(request, requestSchema);
		if (body.response) return body.response;
		const { locale, seen, reviewer, note } = body.data;
		const ref = { ...target, locale };
		return (
			refuse('edit', locale) ??
			inWriteQueue(async () => {
				const { entry, draft, response } = await draftOf(ref, seen);
				if (response) return response;
				const account = people.account(reviewer);
				if (!account || !(await publisherAccess(root, account, ref))) {
					const message = 'Choose someone who can publish this entry';
					return apiError(422, 'invalid', message, { errors: [{ handle: 'reviewer', message }] });
				}
				const open = await viewReview(root, people, ref, userId);
				if (open?.status === 'pending' && open.reviewerCanDecide && !open.may.withdraw) {
					return changed(ref, 'Someone else has already requested a review');
				}
				reviews.request(ref, {
					version: draft.version,
					data: draft.data,
					reviewer,
					requester: userId,
					note,
				});
				notifications.endRequest(ref);
				notifications.add(ref, 'request', reviewer, userId);
				if (reviewer !== userId) mailReviewer(account, entry, note);
				return answer(ref);
			})
		);
	}

	if (action === 'refresh-review') {
		const body = await readBody(request, refreshSchema);
		if (body.response) return body.response;
		const { locale, seen, id } = body.data;
		const ref = { ...target, locale };
		const refused = refuse('edit', locale);
		if (refused && !can(access, 'publish', ref.collection, locale)) return refused;
		return inWriteQueue(async () => {
			const { entry, draft, response } = await draftOf(ref, seen);
			if (response) return response;
			const review = reviews.get(ref);
			if (review?.id !== id) return changed(ref, OUTDATED);
			const account = people.account(review.reviewer);
			if (!account || !(await publisherAccess(root, account, ref))) {
				return apiError(
					422,
					'reviewer-lost',
					'The reviewer can no longer publish this entry. Choose another one.',
				);
			}
			const { version, data } = draft;
			reviews.request(ref, { ...review, version, data });
			notifications.endRequest(ref);
			notifications.add(ref, 'request', review.reviewer, userId);
			// While the request was waiting, the reviewer already had an email about it.
			if (review.status !== 'pending' && review.reviewer !== userId) {
				mailReviewer(account, entry, review.note);
			}
			return answer(ref);
		});
	}

	if (action === 'withdraw-review') {
		const body = await readBody(request, withdrawSchema);
		if (body.response) return body.response;
		const { locale, id } = body.data;
		const ref = { ...target, locale };
		const refused = refuse('view', locale);
		if (refused) return refused;
		const review = reviews.get(ref);
		if (review?.id !== id || review.status !== 'pending') return changed(ref, OUTDATED);
		if (review.requester !== userId) {
			return forbidden('Only the person who requested the review can withdraw it');
		}
		reviews.remove(ref);
		notifications.endRequest(ref);
		return answer(ref);
	}

	if (action === 'decide-review') {
		const body = await readBody(request, decideSchema);
		if (body.response) return body.response;
		const { locale, id, decision, feedback } = body.data;
		const ref = { ...target, locale };
		// The right is checked now, not when the review was requested.
		const refused = refuse('publish', locale);
		if (refused) return refused;
		const review = reviews.get(ref);
		if (review?.id !== id) return changed(ref, OUTDATED);
		if (review.reviewer !== userId) return forbidden('Only the chosen reviewer can decide');
		if (!reviews.decide(id, decision, feedback)) return changed(ref, OUTDATED);
		notifications.endRequest(ref);
		notifications.add(ref, decision, review.requester, userId);
		return answer(ref);
	}
	return undefined;
}
