import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { adminPath, PAGES } from '../../admin-path.ts';
import { can, canSection } from '../access/access.ts';
import type { Account } from '../access/auth.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import { type Blueprint } from '../blueprints/blueprint-schema.ts';
import { changesStructure } from '../../composition.ts';
import type { Values } from '../../merge.ts';
import { createEntry, saveDraft } from './drafts.ts';
import { ClosedSourceError, EntryConflictError, StructureError } from './entry-errors.ts';
import { movePage } from './page-moves.ts';
import { publishEntry, publishReviewed, reviewEntry, unpublishEntry } from './publishing.ts';
import { readEntry, titleOf, type Entry, type EntryRef } from './entry-files.ts';
import { deleteEntry } from './deleted.ts';
import { deleteGuard, deletionError, NotAllowedError } from './deleted-api.ts';
import { findWarnings, pathOf } from './page-checks.ts';
import type { PageIssue } from './page-checks-types.ts';
import { goneSchema, movedSchema, withRedirects, type PageRef } from '../seo/redirects.ts';
import { reviewRequestMail } from '../access/mail.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { handleReviewApi } from './review-api.ts';
import { itemRule, relatedProblem, sourceProblem } from './related.ts';
import { changesLocalPages, inherit, originOnly } from './translations.ts';
import { workLeft } from '../../translated-page.ts';
import { statesOf } from '../../conditions.ts';
import type { Guard } from '../visual/working-copies.ts';
import { entryId } from '../../relations.ts';
import type { EntryReview, EntryVersions } from './content-types.ts';
import {
	isVisible,
	refOf,
	refuse,
	type CollectionContext,
	type EntryContext,
} from './content-context.ts';
import { showChanged, versionsOf } from './entry-view.ts';
import { answer, CLOSED_TERMS, knowsTerms, takenError } from './content-errors.ts';

const seenSchema = z.strictObject({
	live: z.string().optional(),
	draft: z.string().optional(),
});

const fieldsSchema = z.record(z.string(), z.unknown());

const createSchema = z.strictObject({
	locale: z.string(),
	fields: fieldsSchema,
	/** Key of the page above, for a page. */
	parent: z.string().optional(),
});

const moveSchema = z.strictObject({
	parent: z.string().optional(),
	before: z.string().optional(),
	seen: z.string().optional(),
	redirect: movedSchema,
});

export const saveSchema = z.strictObject({
	locale: z.string(),
	changes: fieldsSchema,
	seen: seenSchema,
	/**
	 * For a translation: the values of the origin that the person saw, `null` for an empty one. A
	 * field that is here and not in `changes` was found still right.
	 */
	origin: fieldsSchema.default({}),
});

const deleteSchema = z.strictObject({
	seen: z.record(z.string(), seenSchema),
	redirectTo: goneSchema,
});

export const publishSchema = z.strictObject({ locale: z.string(), seen: seenSchema });

const publishEntrySchema = publishSchema.extend({ redirect: movedSchema });

const unpublishSchema = publishSchema.extend({ redirectTo: goneSchema });

/** What a translation that goes live still takes from the origin, or has from an older one. */
function translationWarnings(
	{ draft, live, origin, outdated, copied }: EntryVersions,
	blueprint: Blueprint,
): PageIssue[] {
	const values = draft ?? live;
	if (!origin || !values) return [];
	const states = statesOf(blueprint, inherit(values, origin, originOnly(blueprint)));
	const left = workLeft(blueprint.fields, {
		values,
		origin,
		outdated: (path) => path in outdated,
		copied: (path) => copied.includes(path),
		hidden: (handle) => states.get(handle)?.hidden === true,
	});
	const warn = (state: 'missing' | 'outdated', text: string): PageIssue[] => {
		const found = left.filter((one) => one.state === state);
		const [first] = found;
		if (!first) return [];
		const amount = found.length === 1 ? '1 text is' : `${found.length} texts are`;
		return [
			{ check: 'localization', kind: 'warning', path: first.path, message: `${amount} ${text}` },
		];
	};
	return [...warn('missing', 'not translated'), ...warn('outdated', 'older than the original')];
}

/** `POST …/entries` */
export async function createNewEntry(context: CollectionContext): Promise<Response> {
	const { project, access, request, userId, people, collection } = context;
	const body = await readBody(request, createSchema);
	if (body.response) return body.response;
	const { locale, fields, parent } = body.data;
	if (!knowsTerms(access, fields)) return forbidden(CLOSED_TERMS);
	if (parent !== undefined && !(await isVisible(context, parent))) return notFound();
	const problem = await relatedProblem(project, access, people, userId, [fields], async () => []);
	if (problem) return forbidden(problem);
	const closed = await sourceProblem(project, access, fields, []);
	if (closed) return forbidden(closed);
	return (
		refuse(context, 'create', locale) ??
		(await answer(async () => {
			const entry = await createEntry(
				project,
				{ collection: collection.handle, locale, parent },
				fields,
				userId,
				can(access, 'design', collection.handle, locale),
			);
			return json({ key: entry.key, locale }, { status: 201 });
		}))
	);
}

/** `PUT …/entries/<key>` */
export async function saveEntry(context: EntryContext): Promise<Response> {
	const { project, access, request, collection } = context;
	const ref = refOf(context);
	const body = await readBody(request, saveSchema);
	if (body.response) return body.response;
	const { locale, changes, seen, origin } = body.data;
	const refused = refuse(context, 'edit', locale);
	if (refused) return refused;
	const closed = await refuseLinks(context, ref, locale, [changes, origin], []);
	if (closed) return closed;
	return await answer(
		async () =>
			json(
				await versionsOf(
					context,
					{ ...ref, locale },
					await saveDraft(
						project,
						{ ...ref, locale },
						changes,
						seen,
						origin,
						can(access, 'design', collection.handle, locale),
					),
				),
			),
		(current) => versionsOf(context, { ...ref, locale }, current),
		changes,
	);
}

/** `DELETE …/entries/<key>`: the entry with all its translations. */
export async function removeEntry(context: EntryContext): Promise<Response> {
	const { project, access, request, userId, people, collection, allLocales, key } = context;
	const ref = refOf(context);
	const id = entryId(collection.handle, key);
	const body = await readBody(request, deleteSchema);
	if (body.response) return body.response;
	if (!(await isVisible(context, key))) return notFound();
	try {
		const guard = deleteGuard(access, collection.handle);
		const { seen, redirectTo: gone } = body.data;
		const leaves = (page: PageRef) => 'entry' in page && page.entry === id;
		await withRedirects(project, { gone, leaves }, () =>
			deleteEntry(project, ref, seen, userId, guard),
		);
	} catch (error) {
		if (!(error instanceof EntryConflictError)) return deletionError(error);
		return apiError(409, 'conflict', 'The entry changed after you opened it. Look at it again.');
	}
	// Another entry can get the same file name one day.
	for (const locale of allLocales) {
		people.reviews.remove({ ...ref, locale });
		people.copies.remove({ ...ref, locale });
		people.shares.remove({ ...ref, locale });
		people.notifications.remove({ ...ref, locale });
	}
	return json({ deleted: true });
}

/** `POST …/pages/entries/<key>/move` */
export async function moveEntry(context: EntryContext): Promise<Response> {
	const { project, access, request, key } = context;
	const body = await readBody(request, moveSchema);
	if (body.response) return body.response;
	const { parent, before, seen, redirect } = body.data;
	for (const page of [key, parent, before]) {
		if (page !== undefined && !(await isVisible(context, page))) return notFound();
	}
	return await answer(async () => {
		const guard = (locales: string[], moved: EntryRef[]) => {
			if (!locales.every((locale) => can(access, 'edit', PAGES, locale))) {
				throw new NotAllowedError('Your role cannot edit every translation of this page');
			}
			if (!moved.every(({ locale }) => can(access, 'publish', PAGES, locale))) {
				throw new NotAllowedError(
					'Published pages would get new addresses. Only someone who can publish them can do this.',
				);
			}
		};
		await withRedirects(project, { moved: redirect }, () =>
			movePage(project, { key, parent, before }, seen, guard),
		);
		return json({ moved: true });
	});
}

/** `POST …/entries/<key>/unpublish` */
export async function unpublish(context: EntryContext): Promise<Response> {
	const { project, request, collection, key } = context;
	const ref = refOf(context);
	const id = entryId(collection.handle, key);
	const body = await readBody(request, unpublishSchema);
	if (body.response) return body.response;
	const { locale, seen, redirectTo: gone } = body.data;
	const leaves = (page: PageRef) => 'entry' in page && page.entry === id && page.locale === locale;
	return (
		refuse(context, 'publish', locale) ??
		(await answer(
			async () => {
				const entry = await withRedirects(project, { gone, leaves }, () =>
					unpublishEntry(project, { ...ref, locale }, seen),
				);
				await showChanged(context, { ...ref, locale });
				return json(await versionsOf(context, { ...ref, locale }, entry));
			},
			(current) => versionsOf(context, { ...ref, locale }, current),
		))
	);
}

/** `GET …/entries/<key>/review`: the check before publishing. */
export async function checkBeforePublishing(context: EntryContext): Promise<Response> {
	const { project, access, query, people, key } = context;
	const ref = refOf(context);
	const locale = query.get('locale') ?? '';
	return (
		refuse(context, 'publish', locale) ??
		(await answer(async () => {
			await showChanged(context, { ...ref, locale });
			const { entry, taken, ...found } = await reviewEntry(project, { ...ref, locale });
			const errors = taken ? [...found.errors, takenError(taken)] : found.errors;
			const current = await versionsOf(context, { ...ref, locale }, entry);
			const asked = people.reviews.get({ ...ref, locale });
			return json({
				current,
				errors: errors.map(({ message, ...error }) => ({ handle: pathOf(error), message })),
				warnings: [
					...(await findWarnings(project, { ...ref, locale }, found)),
					...translationWarnings(current, found.blueprint),
				],
				isUnapproved:
					asked !== undefined &&
					!(asked.status === 'approved' && asked.version === current.seen.draft),
				moved: found.moved
					.filter((page) => can(access, 'view', page.collection, page.locale))
					.sort((a, b) => Number(b.key === key) - Number(a.key === key))
					.map(({ from, to }) => ({ from: from!, to })),
				movedTotal: found.moved.length,
			} satisfies EntryReview);
		}))
	);
}

/** `POST …/entries/<key>/publish` and `publish-reviewed`, which publishes the approved version. */
export async function publish(context: EntryContext, reviewed: boolean): Promise<Response> {
	const { project, request, userId, people } = context;
	const ref = refOf(context);
	const body = await readBody(request, publishEntrySchema);
	if (body.response) return body.response;
	const { locale, seen, redirect } = body.data;
	const target = { ...ref, locale };
	const approved = () => {
		const review = people.reviews.get(target);
		return review?.status === 'approved' ? review.data : undefined;
	};
	return (
		refuse(context, 'publish', locale) ??
		(await answer(
			async () => {
				const entry = await withRedirects(project, { moved: redirect }, () =>
					reviewed
						? publishReviewed(project, target, seen, approved)
						: publishEntry(project, target, seen),
				);
				// The review has served its purpose. Later edits need a new one.
				const requester = people.reviews.get(target)?.requester;
				people.reviews.remove(target);
				people.notifications.endRequest(target);
				people.notifications.add(target, 'published', requester, userId);
				await showChanged(context, target);
				if (people.copies.opened(target)) {
					const by = { id: userId, name: people.account(userId)?.name ?? '' };
					people.copies.note(target, by, { kind: 'published' });
				}
				return json(await versionsOf(context, target, entry));
			},
			(current) => versionsOf(context, { ...ref, locale }, current),
		))
	);
}

/** Requests for review and their threads. */
export async function answerReview(context: EntryContext, action: string): Promise<Response> {
	const { project, access, request, query, userId, people, collection, mailer } = context;
	/** Not awaited: the request is saved, and the reviewer also sees it in the admin. */
	const mailReviewer = (reviewer: Account, entry: Entry, note: string) => {
		const { origin } = new URL(request.url);
		const mail = reviewRequestMail(
			{
				requester: people.account(userId)?.name ?? '',
				title: titleOf(entry),
				collection: collection.title,
				note,
			},
			`${origin}/admin/${adminPath(entry.collection, entry.key)}?locale=${encodeURIComponent(entry.locale)}`,
		);
		void mailer?.send(reviewer.email, mail);
	};
	return await answer(
		async () =>
			(await handleReviewApi(
				project,
				people,
				access,
				request,
				refOf(context),
				action,
				query,
				userId,
				(needed, locale) => refuse(context, needed, locale),
				mailReviewer,
			)) ?? notFound(),
	);
}

/** Why `sent` cannot be saved. What the person already sees in the entry can stay or come back. */
export async function refuseLinks(
	{ project, access, people, userId, collection }: CollectionContext,
	ref: { collection: string; key: string },
	locale: string,
	sent: Record<string, unknown>[],
	known: unknown[],
): Promise<Response | undefined> {
	/** The origin is shown too. */
	const readSeen = async () => {
		const seen = [...known];
		for (const at of [locale, project.config.sites[0]!.locale]) {
			if (!can(access, 'view', collection.handle, at)) continue;
			const entry = await readEntry(project, { ...ref, locale: at }).catch(() => undefined);
			seen.push(entry?.live?.data, entry?.draft?.data);
		}
		return seen;
	};
	if (termIdsIn(sent).size > 0 && !canSection(access, 'taxonomies', 'view')) {
		if (!knowsTerms(access, sent, await readSeen())) return forbidden(CLOSED_TERMS);
	}
	const problem =
		(await relatedProblem(project, access, people, userId, sent, readSeen)) ??
		(await sourceProblem(project, access, sent, await readSeen()));
	return problem ? forbidden(problem) : undefined;
}

/** What a change of a shared copy must keep to. */
export async function rulesOf(
	{ project, access }: CollectionContext,
	ref: EntryRef,
): Promise<{ guard: Guard; origin: Values | undefined }> {
	const locale = project.config.sites[0]!.locale;
	const origin = ref.locale === locale ? undefined : await readEntry(project, { ...ref, locale });
	const source = (origin?.live ?? origin?.draft)?.data;
	const entry = await readEntry(project, ref).catch(() => undefined);
	const seen = [origin, entry].flatMap((one) => [one?.live?.data, one?.draft?.data]);
	const closed = await itemRule(project, access, seen);
	const guardItems: Guard = (_, before, after) => {
		const problem = closed(after, before);
		if (problem) throw new ClosedSourceError(problem);
	};
	if (can(access, 'design', ref.collection, ref.locale)) {
		return { guard: guardItems, origin: source };
	}
	const guard: Guard = (fields, before, after) => {
		// A translation can have the elements of the origin.
		const shown = (values: Values) =>
			ref.locale === locale ? values : inherit(values, source, originOnly({ fields }));
		if (
			changesStructure(fields, shown(before), shown(after)) ||
			(ref.locale !== locale && changesLocalPages(fields, before, after))
		) {
			throw new StructureError();
		}
		guardItems(fields, before, after);
	};
	return { guard, origin: source };
}
