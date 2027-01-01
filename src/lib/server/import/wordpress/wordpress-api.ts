import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { canSection } from '../../access/access.ts';
import type { ApiContext } from '../../api-context.ts';
import { UploadError } from '../../assets/assets.ts';
import type { People } from '../../content/review-api.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../../responses.ts';
import { newFieldTypes } from '../../../wordpress-choice.ts';
import { listTaxonomies } from '../../taxonomies/taxonomies.ts';
import { originOf } from '../agent-prompt.ts';
import type { Imports } from '../imports.ts';
import { pageOf, searched } from '../report-pages.ts';
import {
	MOST_FILES,
	MOST_MEGABYTES,
	type StoredWpImport,
	type WpImports,
} from './wordpress-imports.ts';
import { mayCreate, settle } from './new-types.ts';
import { listTargets, movable, prepareWordPress, proposeChoice } from './transfer.ts';
import type {
	WpChoiceView,
	WpEntries,
	WpImportList,
	WpImportRow,
	WpImportView,
} from './wordpress-types.ts';

export interface WpContext extends Pick<
	ApiContext,
	'project' | 'access' | 'userId' | 'request' | 'path' | 'query'
> {
	auth: Pick<People, 'account'> & { wpImports: WpImports; imports: Imports };
}

export const isWordPressUpload = (method: string, path: string) =>
	method === 'POST' && /^import\/wordpress(?:\/[^/]+\/files)?$/.test(path);

const choiceSchema = z.strictObject({
	types: z.record(
		z.string(),
		z.strictObject({
			collection: z.string(),
			fields: z.record(z.string(), z.string()),
			create: z
				.strictObject({
					title: z.string(),
					fields: z.record(
						z.string(),
						z.strictObject({ type: z.enum(newFieldTypes), taxonomy: z.string().optional() }),
					),
				})
				.optional(),
		}),
	),
	taxonomies: z
		.record(z.string(), z.strictObject({ handle: z.string(), title: z.string() }))
		.optional(),
	without: z.array(z.string()).max(100_000),
});

const busy = (message: string) => apiError(409, 'refused', message);

/**
 * Exports of WordPress. They have drafts and private entries of the whole old site, so only those
 * who may import see them. The caller has checked that the section itself is open.
 */
export async function handleWordPressApi(context: WpContext): Promise<Response> {
	const { project, access, userId, request, path, query, auth } = context;
	const { root } = project;
	const { wpImports } = auth;
	const { method } = request;
	if (!canSection(access, 'import', 'manage')) return forbidden();
	const [, , id, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();
	const locales = project.config.sites.map(({ locale }) => locale);
	const rowOf = (one: StoredWpImport): WpImportRow => {
		const { user, refusal: _, ...row } = one;
		return { ...row, by: auth.account(user)?.name, expires: wpImports.expires(one) };
	};

	if (id === undefined) {
		if (method === 'GET') {
			const rows = wpImports.list().filter(({ state }) => state !== 'uploading');
			return json({ rows: rows.map(rowOf), locales } satisfies WpImportList);
		}
		if (method !== 'POST') return notFound();
		const locale = query.get('locale') ?? '';
		if (!locales.includes(locale)) return notFound();
		const created = wpImports.create({ locale, user: userId });
		const response = await addFile(context, created);
		if (!response.ok) await wpImports.remove(root, created);
		return response;
	}

	const stored = wpImports.get(id);
	if (!stored) return notFound();
	if (method === 'DELETE' && action === undefined) {
		if (wpImports.active?.id === id || wpImports.isReceiving(id)) {
			return busy('The files are in use now. Wait a moment.');
		}
		await wpImports.remove(root, id);
		return new Response(null, { status: 204 });
	}
	if (method === 'POST' && (action === 'files' || action === 'read')) {
		// Somebody else could add a file of another site.
		if (stored.user !== userId) return forbidden();
		if (stored.state !== 'uploading') return busy('These files were read already.');
		if (wpImports.isReceiving(id)) return busy('Another file is still on its way.');
		if (action === 'files') return addFile(context, id);
		if (stored.files.length === 0) return busy('There is no file to read.');
		if (wpImports.active) return busy('Another export is being read. Try again in a minute.');
		wpImports.read(root, id);
		return json({ started: true }, { status: 202 });
	}
	const review = wpImports.review(id);
	if (method === 'POST' && action === 'check') {
		// The result has drafts and private entries of the old site.
		if (stored.user !== userId) return forbidden();
		if (!review) return busy('These files were not read yet.');
		const { data: choice, response } = await readBody(request, choiceSchema);
		if (!choice) return response;
		if (wpImports.active) return busy('Another export is being read. Try again in a minute.');
		if (auth.imports.working) return busy('An import is running. Wait for its end.');
		const { locale, files } = stored;
		wpImports.check(id, async () => {
			const exported = wpImports.open(root, id);
			const { found, parts } = await prepareWordPress({ project, access, userId }, exported, {
				choice,
				review,
				locale,
			});
			// Results that nobody used only fill the list.
			for (const one of auth.imports.list()) {
				if (one.from?.export === id && !auth.imports.run(one.id)) {
					await auth.imports.remove(root, one.id);
				}
			}
			return auth.imports.add(root, undefined, {
				...found,
				file: files.join(', '),
				collections: parts.map(({ collection }) => collection.handle),
				locale,
				user: userId,
				from: { export: id, choice, site: originOf(review?.site.address ?? '') },
			});
		});
		return json({ started: true }, { status: 202 });
	}
	if (method !== 'GET') return notFound();
	if (action === 'choice') {
		if (!review) return notFound();
		const { locale } = stored;
		const targets = await listTargets({ project, access }, locale, {
			pages: movable(review).some(({ name }) => name === 'page'),
		});
		const taxonomies = canSection(access, 'taxonomies', 'view')
			? (await listTaxonomies(root)).map(({ handle, title }) => ({ handle, title }))
			: [];
		const last = auth.imports.list().find(({ from }) => from?.export === id)?.from?.choice;
		return json({
			types: movable(review).map(({ name, title, sources }) => ({ name, title, sources })),
			targets,
			taxonomies,
			mayCreate: mayCreate({ project, access, locale }),
			choice: last
				? settle(last, review.types, targets, taxonomies)
				: proposeChoice(review, targets),
			entries: review.entries
				.filter(({ result }) => result !== 'left')
				.map(({ id, type }) => ({ id, type })),
			mayCheck: stored.user === userId,
			check: wpImports.checkOf(id),
		} satisfies WpChoiceView);
	}
	if (action === undefined) {
		const { entries: _, ...shown } = review ?? {};
		return json({
			...rowOf(stored),
			refusal: stored.refusal,
			review: 'site' in shown ? shown : undefined,
		} satisfies WpImportView);
	}
	if (action !== 'entries' || !review) return notFound();
	const matches = searched(query);
	const [type, status, result, reason] = ['type', 'status', 'result', 'reason'].map((name) =>
		query.get(name),
	);
	const messages = new Map(review.reasons.map(({ id, message }) => [id, message]));
	const found = review.entries.filter(
		(one) =>
			(!type || one.type === type) &&
			(!status || one.status === status) &&
			(!result || one.result === result) &&
			(!reason || one.reasons.includes(reason)) &&
			matches(one.title, one.address),
	);
	const page = pageOf(review.entries.length, found, query);
	return json({
		...page,
		ids: found.filter((one) => one.result !== 'left').map(({ id }) => id),
		rows: page.rows.map((row) => ({
			...row,
			reasons: row.reasons.flatMap((id) => messages.get(id) ?? []),
		})),
	} satisfies WpEntries);
}

async function addFile(
	{ project, request, query, auth }: WpContext,
	id: string,
): Promise<Response> {
	const { wpImports } = auth;
	if (wpImports.get(id)!.files.length >= MOST_FILES) {
		return busy(`One import takes at most ${MOST_FILES} files.`);
	}
	// Only shown to people. It never becomes a path.
	const name = (query.get('name') ?? '').replace(/\p{C}/gu, '').slice(0, 200) || 'export.xml';
	const tooLarge = () =>
		apiError(
			413,
			'too-large',
			`The file is larger than ${MOST_MEGABYTES} MB. Export the site in parts, for example by date.`,
		);
	if (Number(request.headers.get('content-length')) > MOST_MEGABYTES * 1024 * 1024) {
		return tooLarge();
	}
	try {
		await wpImports.addFile(project.root, id, name, request.body);
		return json({ id }, { status: 201 });
	} catch (error) {
		if (!(error instanceof UploadError)) return diskError(error);
		return error.code === 'too-large' ? tooLarge() : apiError(422, 'refused', error.message);
	}
}
