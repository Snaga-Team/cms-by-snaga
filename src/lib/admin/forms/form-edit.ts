import { labelOf } from '../../blueprint-draft.ts';
import { isGroup, sourcesOf, type Condition, type Rule, type RuleGroup } from '../../conditions.ts';
import { formTypes, newFormId, type FormField, type FormFieldType } from '../../form-fields.ts';
import { handleFrom } from '../handle-from.ts';

/**
 * Changes of the fields of a form. In the builder a condition names its field by id, so renaming a
 * handle, even through one that another field has, never mixes the conditions up.
 */

function named(group: RuleGroup, nameOf: (field: string) => string): RuleGroup {
	return {
		...group,
		rules: group.rules.map((rule): Rule | RuleGroup =>
			isGroup(rule) ? named(rule, nameOf) : { ...rule, field: nameOf(rule.field) },
		),
	};
}
const renamed = (fields: readonly FormField[], from: 'handle' | 'id', to: 'handle' | 'id') => {
	const names = new Map(fields.map((field) => [field[from], field[to]]));
	return fields.map((field) =>
		field.conditions
			? {
					...field,
					conditions: field.conditions.map(
						(condition) => named(condition, (one) => names.get(one) ?? one) as Condition,
					),
				}
			: field,
	);
};
export const loadFields = (fields: readonly FormField[]) => renamed(fields, 'handle', 'id');
/** As the server keeps them. */
export const emitFields = (fields: readonly FormField[]) => renamed(fields, 'id', 'handle');

function free(base: string, fields: readonly FormField[]): string {
	const taken = new Set(fields.map(({ handle }) => handle));
	let handle = base;
	for (let next = 2; taken.has(handle); next++) handle = `${base}_${next}`;
	return handle;
}
const handleFor = (label: string, fields: readonly FormField[]) =>
	free(handleFrom(label).replace(/^[^a-z]+/, '') || 'field', fields);

const hasOptions = (type: FormFieldType) => formTypes[type].settings.has('options');
const firstOptions = () => [{ value: 'option_1', label: 'Option 1' }];

export function newField(type: FormFieldType, fields: readonly FormField[]): FormField {
	const { label } = formTypes[type];
	return {
		id: newFormId(),
		type,
		handle: handleFor(label, fields),
		label,
		...(hasOptions(type) && { options: firstOptions() }),
	};
}

/** `undefined` takes a setting away. */
export const patchField = (
	fields: readonly FormField[],
	id: string,
	patch: Partial<FormField>,
): FormField[] =>
	fields.map((field) =>
		field.id === id
			? (Object.fromEntries(
					Object.entries({ ...field, ...patch }).filter(([, value]) => value !== undefined),
				) as FormField)
			: field,
	);

/** The handle follows the label until someone writes it, or the field is saved. */
export function setLabel(
	fields: readonly FormField[],
	id: string,
	label: string,
	isSaved: boolean,
): FormField[] {
	const field = fields.find((one) => one.id === id)!;
	const others = fields.filter((one) => one !== field);
	const follows = !isSaved && field.handle === handleFor(labelOf(field), others);
	return patchField(fields, id, { label, ...(follows && { handle: handleFor(label, others) }) });
}

/** Keeps what the new type has too. */
export function retype(fields: readonly FormField[], id: string, type: FormFieldType): FormField[] {
	return fields.map((field) => {
		if (field.id !== id) return field;
		const { settings } = formTypes[type];
		const kept = Object.entries(field).filter(([name]) => settings.has(name));
		return {
			...(Object.fromEntries(kept) as FormField),
			type,
			...(hasOptions(type) && { options: field.options ?? firstOptions() }),
		};
	});
}

/** Puts the field before another one, or at the end. */
export function moveField(
	fields: readonly FormField[],
	id: string,
	before: string | undefined,
): FormField[] {
	const field = fields.find((one) => one.id === id);
	if (!field || before === id) return [...fields];
	const rest = fields.filter((one) => one !== field);
	const at = before === undefined ? -1 : rest.findIndex((one) => one.id === before);
	return rest.toSpliced(at < 0 ? rest.length : at, 0, field);
}

export function duplicateField(fields: readonly FormField[], id: string) {
	const index = fields.findIndex((one) => one.id === id);
	const field = fields[index]!;
	const copy: FormField = {
		...structuredClone(field),
		id: newFormId(),
		handle: free(field.handle, fields),
		label: `${labelOf(field)} copy`,
	};
	return { fields: fields.toSpliced(index + 1, 0, copy), id: copy.id };
}

/** Labels of the fields whose conditions look at this one. */
export const dependents = (fields: readonly FormField[], id: string): string[] =>
	fields
		.filter(
			(field) => field.id !== id && field.conditions?.some((one) => sourcesOf(one).includes(id)),
		)
		.map(labelOf);
