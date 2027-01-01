import { canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import type { FieldError } from '../../field-types.ts';
import {
	AddressTakenError,
	EntryConflictError,
	EntryNotFoundError,
	InvalidFieldsError,
	PageError,
	StructureError,
	ClosedSourceError,
	TreeChangedError,
} from './entry-errors.ts';
import type { Entry } from './entry-types.ts';
import { NotAllowedError } from './deleted-api.ts';
import { apiError, diskError, forbidden, notFound } from '../responses.ts';
import type { EntryVersions } from './content-types.ts';

export const CLOSED_TERMS =
	'Your role does not open the list of terms, so it cannot choose new ones.';

/**
 * Without the right to Taxonomies a person sees only the terms of their entries. An entry with a
 * guessed term would show its name.
 */
export function knowsTerms(access: Access, fields: unknown, seen: unknown = []): boolean {
	if (canSection(access, 'taxonomies', 'view')) return true;
	const known = termIdsIn(seen);
	return [...termIdsIn(fields)].every((id) => known.has(id));
}

/** Does not say who took it: the user may have no right to see that entry. */
export const takenError = ({ address }: AddressTakenError): FieldError => ({
	handle: 'slug',
	message: `${decodeURI(address)} is already used by another page or entry`,
});

/** Turns the errors of the entry functions into answers the form can act on. */
export async function answer(
	change: () => Promise<Response>,
	/** Shows what is there now, when someone else changed the entry. */
	show?: (current: Entry | undefined) => Promise<EntryVersions>,
	yours?: Record<string, unknown>,
): Promise<Response> {
	try {
		return await change();
	} catch (error) {
		if (error instanceof EntryNotFoundError) return notFound();
		if (error instanceof InvalidFieldsError) {
			return apiError(422, 'invalid', 'Check the highlighted fields', { errors: error.errors });
		}
		if (error instanceof AddressTakenError) {
			const taken = takenError(error);
			return apiError(422, 'invalid', taken.message, { errors: [taken] });
		}
		if (
			error instanceof NotAllowedError ||
			error instanceof StructureError ||
			error instanceof ClosedSourceError
		) {
			return forbidden(error.message);
		}
		if (error instanceof PageError) return apiError(409, 'blocked', error.message);
		if (error instanceof TreeChangedError) {
			const message = 'Someone changed the page tree. Look at it and move the page again.';
			return apiError(409, 'tree-changed', message);
		}
		if (error instanceof EntryConflictError && show) {
			return apiError(409, 'conflict', 'The entry changed after you opened it', {
				current: await show(error.current),
				yours,
			});
		}
		return diskError(error);
	}
}
