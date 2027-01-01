import type { FieldType } from '../../../field-types.ts';
import type { ReportPage } from '../import-types.ts';

/** `whole`: it moves as it is. `noted`: a part is lost or needs a hand. `left`: it stays behind. */
export type WpResult = 'whole' | 'noted' | 'left';
/** `closed`: private or with a password, so it must not get on the site by accident. */
export type WpStatus = 'published' | 'draft' | 'closed' | 'trash';

export interface WpReason {
	/** The same for the same reason of other entries. */
	id: string;
	message: string;
	/** What to do about it. */
	fix: string;
	result: Exclude<WpResult, 'whole'>;
	entries: number;
	/** Titles of the types that have it. */
	types: string[];
}
/** `line`: one line of text. `value`: a field of the old site, which can be anything. */
export type WpKind = 'html' | 'text' | 'line' | 'file' | 'date' | 'terms' | 'value';
/** Something that an entry of WordPress has: `content`, `term:category`, `meta:price`. */
export interface WpSource {
	id: string;
	label: string;
	kind: WpKind;
	/** So many entries have it. */
	entries: number;
	/** What its values look like. Only of a `value`. */
	guess?: WpNewType;
}
/** What a field of a new collection can be. */
export type WpNewType = Extract<
	FieldType,
	| 'text'
	| 'textarea'
	| 'rich_text'
	| 'number'
	| 'toggle'
	| 'date'
	| 'datetime'
	| 'assets'
	| 'taxonomy'
>;
export interface WpNewField {
	type: WpNewType;
	/** Handle of one that is there. Without it the terms go to the new one in `taxonomies`. */
	taxonomy?: string | undefined;
}
export interface WpType {
	/** As WordPress calls it. */
	name: string;
	title: string;
	entries: number;
	whole: number;
	noted: number;
	left: number;
	/** Names of its own fields. */
	fields: string[];
	/** Everything that can go into a field. */
	sources: WpSource[];
}
/** What the CMS does not move at all. */
export interface WpLeftOut {
	title: string;
	count: number;
	reason: string;
}
export interface WpEntry {
	id: string;
	type: string;
	title: string;
	status: WpStatus;
	/** Address on the old site. */
	address: string;
	result: WpResult;
	/** Ids of reasons. */
	reasons: string[];
}
export interface WpReview {
	site: { title: string; address: string };
	/** Everything in the file, to compare with WordPress. */
	found: { title: string; count: number }[];
	counts: Record<WpResult, number>;
	types: WpType[];
	reasons: WpReason[];
	/** Constructors that keep the layout in the text, with the entries built on each. */
	builders: { name: string; entries: number }[];
	leftOut: WpLeftOut[];
	/** About the whole site. */
	warnings: { title: string; text: string }[];
	entries: WpEntry[];
}

export interface WpNewTaxonomy {
	handle: string;
	title: string;
}
export interface WpMove {
	collection: string;
	fields: Record<string, string>;
	/** The collection is made for this type. Its fields are by id of the source, and `fields` is empty. */
	create?: { title: string; fields: Record<string, WpNewField> } | undefined;
}
/** What to take from an export, and where to. */
export interface WpChoice {
	/** By name of the type. The fields are handles by id of the source. */
	types: Record<string, WpMove>;
	/** New ones by id of the source, for all new collections together. */
	taxonomies?: Record<string, WpNewTaxonomy> | undefined;
	/** Ids of entries that stay behind. */
	without: string[];
}
export interface WpTargetField {
	handle: string;
	label: string;
	type: FieldType;
	/** An entry cannot be published without it. */
	required: boolean;
}
export interface WpTarget {
	handle: string;
	title: string;
	/** Without the title and the address: they are filled by themselves. */
	fields: WpTargetField[];
}
export interface WpChoiceView {
	types: Pick<WpType, 'name' | 'title' | 'sources'>[];
	/** Collections that the person may fill. */
	targets: WpTarget[];
	/** Those that a field of a new collection can use. */
	taxonomies: WpNewTaxonomy[];
	/** `fields`: in a collection that is there, by a button and before the check. */
	mayCreate: { collections: boolean; taxonomies: boolean; fields: boolean };
	/** The one before, or a proposal. */
	choice: WpChoice;
	/** Entries that can move, to count them. */
	entries: Pick<WpEntry, 'id' | 'type'>[];
	/** Only the one who uploaded the files can go on. */
	mayCheck: boolean;
	check: WpCheck | undefined;
}
/** `import`: id of the result. */
export type WpCheck =
	{ state: 'running' } | { state: 'refused'; message: string } | { state: 'done'; import: string };

/** A line of the list. */
export interface WpImportRow {
	id: string;
	/** Names of the files on the computer of the person. */
	files: string[];
	locale: string;
	/** Name of the person. Undefined when the account is gone. */
	by: string | undefined;
	created: string;
	/** When the files and the result are deleted. */
	expires: string;
	/** `uploading`: not all files are here yet. */
	state: 'uploading' | 'reading' | 'read' | 'refused';
	/** Of entries that can move. */
	ready: number;
	/** All entries. */
	total: number;
}
export interface WpImportList {
	rows: WpImportRow[];
	/** Languages that content can come in. */
	locales: string[];
}
export interface WpImportView extends WpImportRow {
	/** Why the files could not be read. */
	refusal: string | undefined;
	review: Omit<WpReview, 'entries'> | undefined;
}
export interface WpEntries extends ReportPage<WpEntry> {
	/** All found ones that can move, also on other pages. */
	ids: string[];
}
