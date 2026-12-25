import type { Texts } from '../../taxonomy.ts';

export interface TaxonomyRow {
	handle: string;
	title: string;
	route: string | undefined;
	terms: number;
	/** Titles of collections whose blueprints name it. Only those the person may see. */
	collections: string[];
	updated: string;
	/** Sent back with a change of the settings. */
	seen: string;
}

export interface TaxonomyList {
	rows: TaxonomyRow[];
	mayManage: boolean;
}

export interface TermField {
	handle: string;
	label: string;
	instructions: string | undefined;
	required: boolean;
	long: boolean;
}

export interface TermRow {
	/** `categories/design`. */
	id: string;
	key: string;
	/** In the origin locale. */
	name: string;
	address: string | undefined;
	/** By field and locale. */
	texts: TextsByField;
	/** Outdated translations with the text of the origin that they were made from. */
	outdated: TextsByField;
	/** Entries the person may see. */
	entries: number;
	/** Something the person does not see uses it too. */
	usedElsewhere: boolean;
	updated: string;
	/** Sent back with a change. */
	seen: string;
}

export interface TermList extends TaxonomyRow {
	/** The origin locale comes first. */
	locales: string[];
	/** Start of the address by locale, such as `/de`. */
	prefixes: Record<string, string>;
	fields: TermField[];
	rows: TermRow[];
	mayManage: boolean;
}

/** What the form of a new term needs. */
export type TermForm = Pick<
	TermList,
	'handle' | 'title' | 'route' | 'locales' | 'prefixes' | 'fields'
>;

export interface DeletedThing {
	/** Handle of the taxonomy or key of the term. */
	name: string;
	title: string;
	by: string;
	deleted: string;
	expires: string;
}

export interface DeletedThings {
	/** Where they were. */
	title: string;
	rows: DeletedThing[];
	mayManage: boolean;
}

/** Texts by field and locale. */
export type TextsByField = Record<string, Texts>;
