import { readAccess } from '../access/access.ts';
import type { Access, AccountSource } from '../access/access-types.ts';

/** Ends the work between two entries. Without a message a person did it. */
export class Halt extends Error {}

/** Why the work did not start. The text is for people. */
export class ImportRefusedError extends Error {
	override name = 'ImportRefusedError';
}

/** The disk is full or closed: the next entry would not be written either. */
export const isDiskFailure = (error: unknown) =>
	error instanceof Error &&
	'code' in error &&
	['ENOSPC', 'EDQUOT', 'EROFS', 'EACCES', 'EPERM', 'EIO', 'EMFILE'].includes(String(error.code));

/** Rights of the person now, for work that goes on after their request. */
export async function accessNow(
	root: string,
	auth: AccountSource,
	userId: string,
): Promise<Access> {
	const account = auth.account(userId);
	if (!account || account.disabled) {
		throw new Halt('The account of the person who started it is closed.');
	}
	return readAccess(root, account);
}

/** What to tell people about an error that ended the work. */
export const reasonOf = (error: unknown): string | undefined =>
	error instanceof Halt
		? error.message || undefined
		: isDiskFailure(error)
			? 'The server could not write to the disk.'
			: 'Something went wrong on the server. The log has the details.';
