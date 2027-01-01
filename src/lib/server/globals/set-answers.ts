import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { KeyTakenError } from '../content/deleted.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import type { People } from '../content/review-api.ts';
import { apiError, diskError, forbidden, notFound } from '../responses.ts';
import type { DeletedThings } from '../taxonomies/taxonomies-types.ts';
import {
	eraseSet,
	ImpactChangedError,
	listDeletedSets,
	restoreSet,
	SetNotFoundError,
} from './global-changes.ts';
import type { SetKind } from './globals.ts';

/** For the title and the handle of a new set. */
export const newSetFields = {
	title: z
		.string()
		.trim()
		.min(1, 'Title is required')
		.max(100, 'Use up to 100 characters')
		.regex(/^[^\p{Cc}]*$/u, 'Use one line'),
	handle: z
		.string()
		.trim()
		.min(1, 'Handle is required')
		.max(60, 'Handle is too long')
		.regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, digits and _, starting with a letter'),
};

interface DeletedContext {
	own: { kind: SetKind; title: string };
	project: { root: string };
	people: Pick<People, 'account'>;
	request: Request;
	mayManage: boolean;
}

/** `<area>/deleted` and `<area>/deleted/<handle>/restore`: global sets, menus, templates, sections. */
export async function handleDeletedSets(
	{ own: { kind, title }, project: { root }, people, request, mayManage }: DeletedContext,
	handle: string | undefined,
	action: string | undefined,
): Promise<Response> {
	const { method } = request;
	if (handle === undefined) {
		if (method !== 'GET') return notFound();
		const rows = (await listDeletedSets(root, kind)).map((set) => ({
			name: set.handle,
			title: set.title,
			by: (set.by && people.account(set.by)?.name) ?? 'A deleted user',
			deleted: set.deletedAt,
			expires: set.expires,
		}));
		return json({ title, rows, mayManage } satisfies DeletedThings);
	}
	const isRestore = action === 'restore' && method === 'POST';
	if (!isRestore && !(action === undefined && method === 'DELETE')) return notFound();
	if (!mayManage) return forbidden();
	await (isRestore ? restoreSet : eraseSet)(root, kind, handle);
	return json({ handle });
}

export function globalsError(error: unknown): Response {
	if (error instanceof SetNotFoundError) return notFound();
	if (error instanceof InvalidFieldsError) {
		return apiError(422, 'invalid', 'Check the highlighted fields', { errors: error.errors });
	}
	if (error instanceof ImpactChangedError) {
		return apiError(409, 'impact-changed', 'Something changed after you looked. Look at it again.');
	}
	if (error instanceof KeyTakenError) {
		return apiError(409, 'key-taken', `${error.message}. Delete one of the two first.`);
	}
	return diskError(error);
}
