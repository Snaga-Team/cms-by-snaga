import type { Condition } from './conditions.ts';
import type { Width } from './field-types.ts';

/** Settings of a field as they stand in the file, unknown ones too. */
export interface RawField {
	handle: string;
	type: string;
	label?: string;
	instructions?: string;
	required?: boolean;
	localizable?: boolean;
	placeholder?: string;
	section?: string;
	width?: Width;
	visibility?: 'editable' | 'readonly' | 'hidden';
	conditions?: Condition[];
	error?: string;
	default?: unknown;
	default_from?: 'current_date' | 'current_user' | 'current_locale';
	/** Of a group or a repeater: its own fields, or the handle of a fieldset instead of them. */
	fields?: RawField[];
	sections?: RawSection[];
	fieldset?: string;
	[setting: string]: unknown;
}
export interface RawSection {
	handle: string;
	label: string;
	instructions?: string;
	conditions?: Condition[];
	[setting: string]: unknown;
}
export interface RawTab {
	handle: string;
	label: string;
	sections: RawSection[];
	[setting: string]: unknown;
}
/** What the builder edits. The file is made from it by the server. */
export interface BlueprintDraft {
	title: string;
	/** Undefined for an owner whose fields are a plain list. */
	tabs?: RawTab[] | undefined;
	fields: RawField[];
	/** Only for a menu. */
	max_depth?: number | undefined;
}

export const ownerAreas = ['collections', 'taxonomies', 'globals', 'navigation'] as const;
export type OwnerArea = (typeof ownerAreas)[number];
/** A fieldset is edited like a blueprint, but blueprints use it, not content. */
export type BlueprintArea = OwnerArea | 'fieldsets';

/** A fieldset as its file has it. */
export interface RawFieldset {
	handle: string;
	title: string;
	fields: RawField[];
	/** Undefined for the usual one. */
	sections?: RawSection[] | undefined;
}
type Find = (handle: string) => Pick<RawFieldset, 'fields'> | undefined;

export const isNested = ({ type }: RawField) => type === 'group' || type === 'repeater';
const nestedIn = (field: RawField, find: Find): RawField[] =>
	(field.fieldset === undefined ? field.fields : find(field.fieldset)?.fields) ?? [];

/** How many levels the fields have under them. */
export const levelsIn = (fields: readonly RawField[], find: Find): number =>
	Math.max(0, ...fields.filter(isNested).map((field) => 1 + levelsIn(nestedIn(field, find), find)));

/** Handles of the fieldsets from `from` to `to`, when one contains the other. */
export function trailTo(from: string, to: string, find: Find): string[] | undefined {
	if (from === to) return [from];
	const visit = (fields: readonly RawField[]): string[] | undefined => {
		for (const field of fields.filter(isNested)) {
			const trail =
				field.fieldset === undefined
					? visit(field.fields ?? [])
					: trailTo(field.fieldset, to, find);
			if (trail) return trail;
		}
		return undefined;
	};
	const rest = visit(find(from)?.fields ?? []);
	return rest && [from, ...rest];
}

/** `city` and `address.street` for all fields that store something. */
export const pathsIn = (fields: readonly RawField[], find: Find): string[] =>
	fields.flatMap((field) => {
		if (field.type === 'instructions' || field.type === 'divider') return [];
		if (!isNested(field)) return [field.handle];
		return pathsIn(nestedIn(field, find), find).map((path) => `${field.handle}.${path}`);
	});

/** The same field with fields of its own instead of the link. Handles and values stay. */
export function detach(field: RawField, { fields, sections }: Omit<RawFieldset, 'handle'>) {
	const { fieldset: _, ...rest } = field;
	return { ...rest, ...(sections && { sections }), fields } as RawField;
}

/** `group_code` becomes `Group code`. */
export const labelFrom = (handle: string) => {
	const words = handle.replaceAll('_', ' ').trim();
	return words.charAt(0).toUpperCase() + words.slice(1);
};
export const labelOf = ({ handle, label }: { handle: string; label?: string | undefined }) =>
	label ?? labelFrom(handle);
