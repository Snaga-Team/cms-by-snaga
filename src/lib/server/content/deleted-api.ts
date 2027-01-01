import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { categoriesOf, readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Collection } from '../storage/collections.ts';
import {
	AddressesTakenError,
	eraseEntry,
	KeyTakenError,
	listDeleted,
	readDeleted,
	restoreEntry,
	treeWith,
	type DeletedEntry,
} from './deleted.ts';
import { AddressTakenError, EntryNotFoundError, InvalidFieldsError } from './entry-errors.ts';
import { readAddresses } from './addresses.ts';
import { readTree, titleOf } from './entry-files.ts';
import type { EntryRef, Project } from './entry-types.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from './review-api.ts';
import { findTerms, nameOf } from '../taxonomies/taxonomies.ts';
import { termIds } from '../../taxonomy.ts';
import type { DeletedList, DeletedRow } from './deleted-types.ts';

const restoreSchema = z.strictObject({
	slugs: z.record(z.string(), z.string().trim()).default({}),
});

export class NotAllowedError extends Error {
	override name = 'NotAllowedError';
}

/** Deleting takes all translations along, so the right is needed for each of them. */
export const deleteGuard =
	(access: Access, collection: string) =>
	(locales: string[], moved: EntryRef[] = []) => {
		if (!locales.every((locale) => can(access, 'delete', collection, locale))) {
			throw new NotAllowedError('Your role cannot delete every translation of this entry');
		}
		if (!moved.every(({ locale }) => can(access, 'publish', collection, locale))) {
			throw new NotAllowedError(
				'Published pages inside this one would get new addresses. Your role cannot change them.',
			);
		}
	};

/** Answers for `/admin/api/collections/<collection>/deleted`. The person may see the collection. */
export async function handleDeletedApi(
	project: Project,
	access: Access,
	people: People,
	request: Request,
	collection: Collection,
	key: string | undefined,
	action: string | undefined,
): Promise<Response> {
	const { root, config } = project;
	const { method } = request;
	const { handle } = collection;
	const hasCategories = categoriesOf(await readBlueprint(root, collection)) !== undefined;
	const origin = config.sites[0]!.locale;
	const guard = deleteGuard(access, handle);

	const tree = handle === PAGES ? (await readTree(root)).tree : undefined;

	/** Undefined when the person may see no locale of it. */
	async function view(entry: DeletedEntry): Promise<DeletedRow | undefined> {
		const { versions, key, by, deletedAt, expires } = entry;
		const shown = config.sites
			.map(({ locale }) => locale)
			.filter((locale) => can(access, 'view', handle, locale))
			.map((locale) => versions.find((version) => version.locale === locale))
			.find((version) => version !== undefined);
		if (!shown) return undefined;
		const { slug, category } = (shown.draft ?? shown.live)!.data;
		const terms = await findTerms(root, new Set(hasCategories ? termIds(category) : []));
		const addresses = await readAddresses(project, collection, tree && treeWith(tree, entry));
		return {
			key,
			title: titleOf(shown),
			address: addresses.planned(shown, slug),
			category:
				[...terms.values()].map((term) => nameOf(term, shown.locale, origin)).join(', ') ||
				undefined,
			by: (by && people.account(by)?.name) ?? 'A deleted user',
			deleted: deletedAt,
			expires,
			mayRestore: versions.every(({ locale }) => can(access, 'delete', handle, locale)),
		};
	}

	if (key === undefined) {
		if (method !== 'GET') return notFound();
		const rows = await Promise.all((await listDeleted(root, handle)).map(view));
		return json({
			title: collection.title,
			hasAddresses: collection.route !== undefined,
			hasCategories,
			rows: rows.filter((row) => row !== undefined),
		} satisfies DeletedList);
	}

	const target = { collection: handle, key };
	const entry = await readDeleted(root, target);
	const row = entry && (await view(entry));
	if (!row) return notFound();
	if (action === undefined && method === 'GET') return json(row);
	try {
		if (action === undefined && method === 'DELETE') {
			await eraseEntry(project, target, guard);
			return json({ deleted: true });
		}
		if (action === 'restore' && method === 'POST') {
			const body = await readBody(request, restoreSchema);
			if (body.response) return body.response;
			await restoreEntry(project, target, body.data.slugs, guard);
			return json({ key });
		}
	} catch (error) {
		return deletionError(error);
	}
	return notFound();
}

export function deletionError(error: unknown): Response {
	if (error instanceof NotAllowedError) return forbidden(error.message);
	if (error instanceof EntryNotFoundError) return notFound();
	if (error instanceof KeyTakenError) {
		return apiError(
			409,
			'key-taken',
			'Another entry has the same file name. Delete one of them permanently or rename its file.',
		);
	}
	if (error instanceof AddressesTakenError) {
		return apiError(409, 'address-taken', 'Something else uses this address now', {
			taken: error.taken,
		});
	}
	if (error instanceof AddressTakenError) {
		return apiError(
			409,
			'address-taken',
			`A page inside this one would get the address ${decodeURI(error.address)}, which is already used. Change its slug first.`,
		);
	}
	if (error instanceof InvalidFieldsError) {
		return apiError(422, 'invalid', 'Check the highlighted fields', { errors: error.errors });
	}
	return diskError(error);
}
