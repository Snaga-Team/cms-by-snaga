import type { BlueprintArea } from '../../blueprint-draft.ts';

/** One place where a fieldset stands. */
export interface FieldsetUse {
	area: BlueprintArea;
	owner: string;
	/** `Partner / Contact / Address`: the owner and the labels of the fields. */
	path: string;
	/** `contact/address`, to open it in the builder. */
	field: string;
	/** False inside another fieldset: the link is in that one. */
	isDirect: boolean;
}

/** A blueprint that gets the change of a fieldset. */
export interface Consumer {
	area: BlueprintArea;
	owner: string;
	title: string;
	/** Entries, terms or sets of values. */
	uses: number;
	/** What stops the change. */
	errors: string[];
}
