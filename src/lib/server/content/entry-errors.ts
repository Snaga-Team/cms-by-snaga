import type { FieldError } from '../blueprints/blueprint-types.ts';
import type { Entry, EntryRef } from './entry-files.ts';

/** The person may edit what is on the page, but not what the page is made of. */
export class StructureError extends Error {
	override name = 'StructureError';
	override message = 'Your role allows editing the content of elements, not adding or moving them.';
}

/** After the edit an element would show a source that the person may not see. */
export class ClosedSourceError extends Error {
	override name = 'ClosedSourceError';
}

export class InvalidFieldsError extends Error {
	override name = 'InvalidFieldsError';
	readonly errors: FieldError[];
	constructor(errors: FieldError[]) {
		super(errors.map(({ message }) => message).join('. '));
		this.errors = errors;
	}
}

/** One value of a form that cannot be saved. */
export const invalid = (handle: string, message: string) =>
	new InvalidFieldsError([{ handle, message }]);

/** Unknown and malformed names give the same error, so a caller cannot tell them apart. */
export class EntryNotFoundError extends Error {
	override name = 'EntryNotFoundError';
}

export class EntryConflictError extends Error {
	override name = 'EntryConflictError';
	/** What is on disk now. Undefined when the entry is gone. */
	readonly current: Entry | undefined;
	constructor(current: Entry | undefined) {
		super('The entry changed after it was opened');
		this.current = current;
	}
}

export class AddressTakenError extends Error {
	override name = 'AddressTakenError';
	readonly address: string;
	/** An entry, or a term with its taxonomy as the collection. */
	readonly takenBy: EntryRef;
	constructor(address: string, { collection, key, locale }: EntryRef) {
		super(`${address} is already used by ${collection}/${key} (${locale})`);
		this.address = address;
		this.takenBy = { collection, key, locale };
	}
}

/** The tree of pages changed after the person saw it. */
export class TreeChangedError extends Error {
	override name = 'TreeChangedError';
}

/** Other pages or translations do not allow this change. The message is for people. */
export class PageError extends Error {
	override name = 'PageError';
}
