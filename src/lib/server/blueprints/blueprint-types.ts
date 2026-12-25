import type {
	BlueprintArea,
	BlueprintDraft,
	OwnerArea,
	RawFieldset,
} from '../../blueprint-draft.ts';
import type { Tab } from '../../field-types.ts';
import type { Field } from './blueprint-schema.ts';
import type { TermName } from '../content/content-types.ts';
import type { Consumer, FieldsetUse } from './fieldsets-types.ts';
import type { FormName, RelatedChoices } from '../content/related-types.ts';
import type { SchemaChange, UnusedValues } from './schema-changes-types.ts';

export interface BlueprintRow {
	area: OwnerArea;
	owner: string;
	/** Title of the blueprint. */
	title: string;
	path: string;
	ownerTitle: string;
	/** Undefined when the file is broken: its owner says why in the log. */
	fields: number | undefined;
	/** Undefined while there is no file. */
	updated: string | undefined;
	/** Entries, terms or sets of values that use it. */
	uses: number;
}

export interface BlueprintList {
	rows: BlueprintRow[];
	mayManage: boolean;
}

export interface FieldsetRow {
	handle: string;
	title: string;
	path: string;
	/** Undefined when the file is broken. */
	fields: number | undefined;
	updated: string | undefined;
	/** Blueprints that use it, also through other fieldsets. */
	blueprints: number;
	/** Other fieldsets with it: enough to be in use. */
	fieldsets: number;
}

export interface FieldsetList {
	rows: FieldsetRow[];
	mayManage: boolean;
}

export interface FieldsetUsage {
	title: string;
	uses: FieldsetUse[];
	/** Sent back with a removal. */
	seen: string | undefined;
}

export interface Named {
	handle: string;
	title: string;
}

export interface BlueprintView {
	area: BlueprintArea;
	owner: string;
	ownerTitle: string;
	path: string;
	uses: number;
	draft: BlueprintDraft;
	/** Protected fields: the CMS needs them. */
	system: string[];
	/** Handles that a new field cannot have. */
	reserved: string[];
	/** Values that are still in saved content, but no field shows them. */
	unused: UnusedValues[];
	/** The same inside groups, repeaters and fieldsets. */
	reservedInside: string[];
	/** In how many entries, terms or locales a field has values. A nested one is `group/field`. */
	used: Record<string, number>;
	unknown: { handle: string; settings: string[] }[];
	yaml: string;
	/** Sent back with a save. */
	seen: string | undefined;
	containers: Named[];
	taxonomies: Named[];
	collections: Named[];
	/** Empty without the right to Forms. */
	forms: FormName[];
	fieldsets: RawFieldset[];
	locales: string[];
	mayManage: boolean;
	seesLibrary: boolean;
}

/** A blueprint that is not saved, as the form would show it. */
export interface BlueprintCheck extends RelatedChoices {
	errors: FieldError[];
	yaml: string;
	changes: SchemaChange[];
	/** Sent back with a save: the person saw these changes. */
	reviewed: string;
	/** Undefined while the settings cannot be read. */
	fields: Field[] | undefined;
	tabs: Tab[] | undefined;
	/** What a new entry would start with. */
	defaults: Record<string, unknown>;
	/** Only for a fieldset: blueprints that change with it. */
	consumers: Consumer[];
	/** What would stop publishing `values`. */
	valueErrors: FieldError[];
	choices: Record<string, TermName[]> | undefined;
}

export interface FieldError {
	handle: string;
	message: string;
	/** For an element of a page: its property, which `handle` does not name. */
	prop?: string;
	/** The mistake is in where the value comes from. */
	isBinding?: boolean;
}
