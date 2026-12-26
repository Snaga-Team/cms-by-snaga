import { z } from 'zod';
import { indexHandles } from '../../indexing.ts';
import { ANY_CONTAINER, assetTypeNames } from '../../asset-types.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import type { Components } from '../../composition.ts';
import {
	conditionActions,
	operators,
	type Condition,
	type Rule,
	type RuleGroup,
} from '../../conditions.ts';
import {
	codeLanguages,
	layoutHandles,
	seoHandles,
	socialHandles,
	plainSections,
	textFormats,
	WIDTHS,
	type FieldType,
	type Tab,
} from '../../field-types.ts';
import { linkKinds } from '../../relations.ts';
import { formIdPattern } from '../../form-fields.ts';
import { MAX_PATTERN_LENGTH } from './pattern.ts';
import { richTextFeatures } from '../../rich-text.ts';

/** Where a new entry can take a value from. */
const defaultSources = ['current_date', 'current_user', 'current_locale'] as const;

export const colorPattern = /^#[0-9a-f]{6}$/i;

const scalar = z.union([z.string(), z.number(), z.boolean()]);

const ruleSchema: z.ZodType<Rule | RuleGroup> = z.lazy(() =>
	z.union([
		z.object({ match: z.enum(['all', 'any']), rules: z.array(ruleSchema).min(1) }),
		z.object({
			field: z.string().min(1),
			operator: z.enum(operators),
			value: z.union([scalar, z.array(scalar)]).optional(),
		}),
	]),
);

const conditionSchema: z.ZodType<Condition> = z.object({
	action: z.enum(conditionActions),
	match: z.enum(['all', 'any']).default('all'),
	rules: z.array(ruleSchema).min(1),
});

const handleSchema = z.string().regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, digits and _');

const common = {
	handle: handleSchema,
	label: z.string().min(1).optional(),
	instructions: z.string().optional(),
	required: z.boolean().default(false),
	/** `false`: edited only in the origin locale, and every translation has the same value. */
	localizable: z.boolean().default(true),
	placeholder: z.string().optional(),
	/** Handle of a section in `tabs`. */
	section: z.string().optional(),
	width: z.literal(WIDTHS).optional(),
	/** How the form shows the field. It is not a protection: roles give rights, fields do not. */
	visibility: z.enum(['editable', 'readonly', 'hidden']).optional(),
	conditions: z.array(conditionSchema).optional(),
	/** Told instead of the usual text when a rule of the field is broken. */
	error: z.string().min(1).optional(),
	/** For a new entry only. */
	default: z.unknown().optional(),
	default_from: z.enum(defaultSources).optional(),
};

const withLabel = <T extends { handle: string; label?: string | undefined }>(item: T) => ({
	...item,
	label: item.label ?? labelFrom(item.handle),
});

const sectionSchema = z
	.object({
		handle: handleSchema,
		label: z.string().min(1).optional(),
		instructions: z.string().optional(),
		conditions: z.array(conditionSchema).optional(),
	})
	.transform(withLabel);

const hasNoRepeats = (items: { handle: string }[]) =>
	new Set(items.map(({ handle }) => handle)).size === items.length;

const nested = {
	/** Handle of a fieldset that the fields come from. */
	fieldset: z
		.string()
		.regex(/^[a-z][a-z0-9_]*$/, 'Choose a fieldset')
		.optional(),
	sections: z
		.array(sectionSchema)
		.refine(hasNoRepeats, 'Two sections have the same handle')
		.optional()
		.transform((sections) => (sections?.length ? sections : plainSections())),
	// Annotated, because a type cannot be inferred from itself.
	fields: z.lazy((): z.ZodType => nestedFieldsSchema).default([]),
};

const hasOneSource = ({ fieldset, fields }: { fieldset?: string | undefined; fields?: unknown }) =>
	fieldset === undefined || !(fields as unknown[]).length;

const SOURCES = 'Use fieldset or fields, not both';

const count = z.number().int().min(1).optional();

const counts = { min: count, max: count };

const areInOrder = ({ min, max }: { min?: unknown; max?: unknown }) =>
	min === undefined || max === undefined || (min as number) <= (max as number);

const ORDER = 'min is larger than max';

const optionSchema = z.object({ value: z.string().min(1), label: z.string().min(1) });

const optionsSchema = z
	.array(optionSchema)
	.min(1, 'Add an option')
	.refine(
		(options) => new Set(options.map(({ value }) => value)).size === options.length,
		'Duplicate option value',
	);

const lengths = {
	min_length: z.number().int().min(1).optional(),
	max_length: z.number().int().min(1).optional(),
};

const areLengthsInOrder = ({
	min_length = 0,
	max_length = Infinity,
}: {
	min_length?: number | undefined;
	max_length?: number | undefined;
}) => min_length <= max_length;

const LENGTH_ORDER = 'min_length is larger than max_length';

const isPattern = (pattern: string) => {
	try {
		new RegExp(pattern, 'u');
		return true;
	} catch {
		return false;
	}
};

const handleOfOther = z.string().regex(/^[a-z0-9_-]+$/, 'Choose one');

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

export const dateTimeSchema = z.iso.datetime({ local: true, offset: false, precision: -1 });

/** Unknown settings are kept in the file and reported in the builder. */
export const fieldSchemas = {
	text: z
		.object({
			...common,
			...lengths,
			type: z.literal('text'),
			/** Checked before the text goes live. */
			format: z.enum(textFormats).optional(),
			/** A regular expression for the whole text. */
			pattern: z
				.string()
				.min(1)
				.max(MAX_PATTERN_LENGTH, `Use at most ${MAX_PATTERN_LENGTH} characters`)
				.refine(isPattern, 'Not a regular expression')
				.optional(),
			/** No other live entry of the collection has it in the same locale. */
			unique: z.boolean().optional(),
		})
		.refine(areLengthsInOrder, LENGTH_ORDER),
	textarea: z
		.object({
			...common,
			...lengths,
			type: z.literal('textarea'),
			rows: z.number().int().min(1).max(50).optional(),
		})
		.refine(areLengthsInOrder, LENGTH_ORDER),
	rich_text: z.object({
		...common,
		type: z.literal('rich_text'),
		max_length: z.number().int().min(1).optional(),
		/** Everything when missing. */
		allow: z.array(z.enum(richTextFeatures)).optional(),
	}),
	number: z
		.object({
			...common,
			type: z.literal('number'),
			integer: z.boolean().optional(),
			min: z.number().optional(),
			max: z.number().optional(),
			step: z.number().positive().optional(),
			/** Digits after the point. */
			precision: z.number().int().min(0).max(10).optional(),
		})
		.refine(areInOrder, ORDER),
	toggle: z.object({
		...common,
		type: z.literal('toggle'),
		on_label: z.string().optional(),
		off_label: z.string().optional(),
	}),
	select: z
		.object({
			...common,
			...counts,
			type: z.literal('select'),
			options: optionsSchema,
			multiple: z.boolean().optional(),
		})
		.refine(areInOrder, ORDER),
	radio: z.object({ ...common, type: z.literal('radio'), options: optionsSchema }),
	checkboxes: z
		.object({ ...common, ...counts, type: z.literal('checkboxes'), options: optionsSchema })
		.refine(areInOrder, ORDER),
	date: z
		.object({
			...common,
			type: z.literal('date'),
			min: z.iso.date().optional(),
			max: z.iso.date().optional(),
		})
		.refine(areInOrder, ORDER),
	time: z
		.object({
			...common,
			type: z.literal('time'),
			min: timeSchema.optional(),
			max: timeSchema.optional(),
			/** In minutes. */
			step: z.number().int().min(1).max(720).optional(),
		})
		.refine(areInOrder, ORDER),
	datetime: z
		.object({
			...common,
			type: z.literal('datetime'),
			min: dateTimeSchema.optional(),
			max: dateTimeSchema.optional(),
			step: z.number().int().min(1).max(720).optional(),
		})
		.refine(areInOrder, ORDER),
	assets: z
		.object({
			...common,
			type: z.literal('assets'),
			/** Handle of the container that the files come from. */
			container: handleOfOther.or(z.literal(ANY_CONTAINER)),
			/** Only files of this folder and of the folders inside it. */
			folder: z
				.string()
				.default('')
				.transform((path) => path.normalize('NFC').replace(/^\/+|\/+$/g, '')),
			/** All formats of the container when missing. */
			types: z.array(z.enum(assetTypeNames)).min(1).optional(),
			/** `max: 1` makes it a single picture, no limit makes it a gallery. */
			...counts,
		})
		.refine(areInOrder, ORDER),
	link: z.object({
		...common,
		type: z.literal('link'),
		/** Everything when missing. */
		targets: z.array(z.enum(linkKinds)).min(1).optional(),
	}),
	entries: z
		.object({
			...common,
			...counts,
			type: z.literal('entries'),
			/** Handles of the collections that the entries come from. */
			collections: z.array(handleOfOther).min(1, 'Choose a collection'),
		})
		.refine(areInOrder, ORDER),
	taxonomy: z
		.object({
			...common,
			type: z.literal('taxonomy'),
			/** Handle of the taxonomy that the terms come from. */
			taxonomy: handleOfOther,
			/** `max: 1` makes it a single choice. */
			...counts,
			display: z.enum(['select', 'checkboxes']).default('select'),
			/** The form can create a term, if the person may manage taxonomies. */
			create: z.boolean().default(false),
		})
		.refine(areInOrder, ORDER),
	users: z.object({ ...common, ...counts, type: z.literal('users') }).refine(areInOrder, ORDER),
	forms: z
		.object({
			...common,
			...counts,
			type: z.literal('forms'),
			/** Ids of the forms that fit. Every form when missing. */
			forms: z.array(z.string().regex(formIdPattern)).min(1).optional(),
		})
		.refine(areInOrder, ORDER),
	group: z.object({ ...common, ...nested, type: z.literal('group') }).refine(hasOneSource, SOURCES),
	repeater: z
		.object({
			...common,
			...nested,
			/** Of rows. */
			...counts,
			type: z.literal('repeater'),
			/** `false`: rows stay in the order they were added in. */
			ordering: z.boolean().optional(),
		})
		.refine(areInOrder, ORDER)
		.refine(hasOneSource, SOURCES),
	/** The handle of a menu. The component gets the menu as the site shows it. */
	menu: z.object({ ...common, type: z.literal('menu') }),
	/** The collection whose entries a list shows. */
	collection: z.object({ ...common, type: z.literal('collection') }),
	/** Terms that the entries of that list have. */
	collection_terms: z.object({ ...common, type: z.literal('collection_terms') }),
	/** Elements and components of a page. */
	visual_editor: z.object({
		...common,
		type: z.literal('visual_editor'),
		width: z.literal(100, 'The Visual Editor takes the full width').optional(),
	}),
	color: z.object({
		...common,
		type: z.literal('color'),
		/** Colors to choose from, such as `#c0471a`. */
		palette: z
			.array(
				z.object({
					value: z.string().regex(colorPattern, 'Use a color such as #c0471a'),
					label: z.string().min(1),
				}),
			)
			.optional(),
		/** `false`: only colors of the palette. */
		custom: z.boolean().optional(),
	}),
	code: z.object({
		...common,
		type: z.literal('code'),
		language: z.enum(codeLanguages).optional(),
	}),
	json: z.object({ ...common, type: z.literal('json') }),
	instructions: z.object({ ...common, type: z.literal('instructions') }),
	divider: z.object({ ...common, type: z.literal('divider') }),
} satisfies Record<FieldType, z.ZodType>;

/** Settings that this version reads for the type. Undefined for a type it does not know. */
export const settingsOf = (type: string): ReadonlySet<string> | undefined =>
	Object.hasOwn(fieldSchemas, type)
		? new Set(Object.keys(fieldSchemas[type as FieldType].shape))
		: undefined;

/** Of any type. A setting that is not here belongs to someone else and stays in the file. */
export const knownSettings: ReadonlySet<string> = new Set(
	Object.values(fieldSchemas).flatMap(({ shape }) => Object.keys(shape)),
);

/** A type this version does not know. Its value is kept, but cannot be edited or checked. */
const unsupportedSchema = z
	.object({ ...common, type: z.string() })
	.transform(({ type, ...field }) => ({
		...field,
		type: 'unsupported' as const,
		originalType: type,
	}));

interface Inside {
	/** With those of the fieldset, once the blueprint is read. */
	fields: Field[];
}

interface WithComponents {
	/** Everything that can be in it, once the blueprint is read. */
	components: Components;
}

type WithFields<T> = T extends { type: 'group' | 'repeater' }
	? Omit<T, 'fields'> & Inside
	: T extends { type: 'visual_editor' }
		? T & WithComponents
		: T;

type ParsedField =
	| WithFields<z.infer<(typeof fieldSchemas)[keyof typeof fieldSchemas]>>
	| z.infer<typeof unsupportedSchema>;

/** A field as a developer writes it for a component. */
export type FieldSettings = {
	[Type in Exclude<FieldType, 'visual_editor'>]: z.input<(typeof fieldSchemas)[Type]>;
}[Exclude<FieldType, 'visual_editor'>];

export type Field = ParsedField & {
	label: string;
	/** Protected: the CMS needs it, so it is always there, required and editable. */
	system?: boolean;
};

export const fieldSchema = z.looseObject({ type: z.string() }).transform((raw, context): Field => {
	const schema = (
		Object.hasOwn(fieldSchemas, raw.type)
			? fieldSchemas[raw.type as keyof typeof fieldSchemas]
			: unsupportedSchema
	) as z.ZodType<ParsedField>;
	const result = schema.safeParse(raw);
	if (!result.success) {
		for (const { message, path } of result.error.issues) {
			context.addIssue({ code: 'custom', message, path });
		}
		return z.NEVER;
	}
	const field = { ...result.data, label: result.data.label ?? labelFrom(result.data.handle) };
	return field.type === 'visual_editor' ? { ...field, components: {} } : (field as Field);
});

/** Names that the CMS uses in the same files. */
export const keptHandles: readonly string[] = [
	'author',
	'translated_from',
	...layoutHandles,
	...seoHandles,
	...socialHandles,
	...indexHandles,
];

/** Not inside groups, repeaters and fieldsets either: values are found by these names. */
export const reservedInside = ['constructor', 'asset', 'term', 'entry', 'user'];

const nestedFieldsSchema = z.array(fieldSchema).superRefine((fields, context) => {
	const seen = new Set<string>();
	fields.forEach(({ handle }, index) => {
		if (seen.has(handle)) {
			context.addIssue({
				code: 'custom',
				message: `Duplicate handle "${handle}"`,
				path: [index, 'handle'],
			});
		}
		seen.add(handle);
	});
});

const fieldsSchema = nestedFieldsSchema.superRefine((fields, context) => {
	fields.forEach(({ handle, type }, index) => {
		if (keptHandles.includes(handle)) {
			context.addIssue({
				code: 'custom',
				message: `"${handle}" is kept by the CMS. Use another handle, such as ${handle}_name`,
				path: [index, 'handle'],
			});
		}
		if ((handle === 'title' || handle === 'slug') && type !== 'text') {
			context.addIssue({
				code: 'custom',
				message: `"${handle}" is a system field and must have type text`,
				path: [index, 'type'],
			});
		}
	});
});

const tabSchema = z
	.object({
		handle: handleSchema,
		label: z.string().min(1).optional(),
		sections: z.array(sectionSchema).default([]),
	})
	.transform(withLabel);

const tabsSchema: z.ZodType<Tab[]> = z
	.array(tabSchema)
	.refine(hasNoRepeats, 'Two tabs have the same handle')
	.refine(
		(tabs) => hasNoRepeats(tabs.flatMap(({ sections }) => sections)),
		'Two sections have the same handle',
	);

export const blueprintSchema = z.object({
	title: z.string().min(1),
	/** The layout of the form. A field without a section of its own is in the first one. */
	tabs: tabsSchema.optional(),
	fields: fieldsSchema,
});

export interface Blueprint {
	title: string;
	fields: Field[];
	/** Undefined for a form without tabs. */
	tabs?: Tab[] | undefined;
}

/** Fields that groups, repeaters and other fieldsets can take. */
export const fieldsetSchema = z.object({
	title: z.string().min(1),
	sections: nested.sections,
	fields: nestedFieldsSchema,
});

export type Fieldset = z.infer<typeof fieldsetSchema>;

export type Form = Pick<Blueprint, 'fields' | 'tabs'>;

export const menuSchema = z.object({
	title: z.string().min(1),
	/** Levels of the tree. The entries of a group are one too. */
	max_depth: z.number().int().min(1).max(5).default(2),
	/** Texts and other values of every item, besides its label and its link. */
	item_fields: fieldsSchema.default([]),
});

const percent = z.number().min(0).max(100);

/** A part of a picture for one place. */
export const placeCropSchema = z.strictObject({
	x: percent,
	y: percent,
	width: percent.positive(),
});
