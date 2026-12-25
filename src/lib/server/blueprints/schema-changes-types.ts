import type { RawField } from '../../blueprint-draft.ts';
import type { Owner } from './blueprint-files-types.ts';

export type ChangeKind =
	| 'added'
	| 'edited'
	| 'removed'
	/** With its values. */
	| 'renamed'
	/** Without them. */
	| 'handle'
	/** The field shows values that no field had. */
	| 'restored'
	| 'type'
	| 'required'
	| 'localizable'
	/** What the values of the field refer to, or how many it takes. */
	| 'setting';

/** An entry, a term or a locale of a set. */
export interface Thing {
	id: string;
	/** Titles by locale: a person can be allowed to see only some of them. */
	titles: Map<string, string>;
	isDeleted: boolean;
	owner: Pick<Owner, 'area' | 'handle'>;
	key: string;
}

export interface Change {
	kind: ChangeKind;
	/** `billing/city` in the new blueprint, for a removed field in the old one. */
	path: string;
	label: string;
	from?: string | undefined;
	to?: string | undefined;
	things: Map<string, Thing>;
	/** Those of `things` that the change cannot take. Their values would be lost. */
	blocked: Map<string, Thing>;
}

export interface AffectedThing {
	title: string;
	/** Address in the admin. */
	path: string;
}

export interface SchemaChange extends Pick<Change, 'kind' | 'path' | 'label' | 'from' | 'to'> {
	uses: number;
	blocked: number;
	/** Has to be seen before it is saved. */
	isRisky: boolean;
	/** The first of those that need work, only what the person may open. */
	affected: AffectedThing[];
}

/** Values that no field shows. */
export interface UnusedValues {
	/** `billing/city` */
	path: string;
	uses: number;
	/** Fields that would show all of them, the likely one first. Empty: only a person can tell. */
	fields: RawField[];
}
