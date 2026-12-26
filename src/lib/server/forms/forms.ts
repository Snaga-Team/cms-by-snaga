import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { z } from 'zod';
import { labelOf } from '../../blueprint-draft.ts';
import { findLoop, isGroup, sourcesOf, statesOf, type RuleGroup } from '../../conditions.ts';
import {
	asRaw,
	formActions,
	formIdPattern,
	formTypes,
	isFormType,
	isTick,
	newFormId,
	newSettings,
	subjectParts,
	uniqueRecipients,
	type FormField,
	type FormSettings,
} from '../../form-fields.ts';
import type { Cleanup } from '../cleanup.ts';
import type { Project } from '../content/entry-files.ts';
import { checkFields, isEmpty } from '../blueprints/field-checks.ts';
import { fieldSchema, type Field } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { KeyTakenError } from '../content/deleted.ts';
import {
	cleanFolders,
	deletedFolder,
	deleteFolder,
	eraseFolder,
	exists,
	listDeleted,
	readDeletedFolder,
	restoreFolder,
	trashOf,
	type Deleted,
} from '../content/deleted-folders.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import {
	inWriteQueue,
	listFiles,
	readYaml,
	readYamlCached,
	writeFileAtomic,
} from '../storage/files.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Forms');

/**
 * A form is `forms/<handle>/form.yaml`. Its handle and the handles of its fields can change, so
 * pages and answers refer to the ids. Answers are never here: these files go to Git.
 */
const AREA = 'forms';
const FILE = 'form.yaml';

export class FormNotFoundError extends Error {
	override name = 'FormNotFoundError';
}
/** Somebody saved it after it was opened. */
export class FormChangedError extends Error {
	override name = 'FormChangedError';
}

export const formTitle = z
	.string()
	.trim()
	.min(1, 'Title is required')
	.max(100, 'Use up to 100 characters');
const isFormHandle = (handle: string) =>
	/^[a-z][a-z0-9_]{0,59}$/.test(handle) && handle !== 'deleted';
/** `deleted` is a part of an API address. */
export const formHandle = z
	.string()
	.refine((handle) => handle !== 'deleted', 'Choose another handle')
	.refine(
		(handle) => handle === 'deleted' || isFormHandle(handle),
		'Use up to 60 lowercase letters, digits and _, starting with a letter',
	);

export const settingsSchema: z.ZodType<FormSettings> = z.strictObject({
	notifications: z.strictObject({
		enabled: z.boolean(),
		/** Checked by `checkForm`, which says which one is wrong. */
		recipients: z
			.array(z.string().trim())
			.transform(uniqueRecipients)
			.refine((all) => all.length <= 20, 'Use up to 20 addresses'),
		reply_to: z.string().optional(),
		subject: z.string().trim().max(200, 'Use up to 200 characters').optional(),
	}),
	spam: z
		.strictObject({
			honeypot: z.boolean().default(true),
			rate_limit: z.boolean().default(true),
			per_minute: z
				.int('Enter a whole number')
				.min(1, 'Use a number from 1 to 1000')
				.max(1000, 'Use a number from 1 to 1000')
				.default(5),
		})
		.default(() => newSettings().spam),
	retention: z
		.strictObject({
			submissions_months: z.int().min(1).max(120).optional(),
			spam_days: z.int().min(1).max(3650).optional(),
		})
		.default({}),
});

/** Settings are checked by `checkForm`, which says where a mistake is. */
export const fieldsSchema = z
	.array(z.looseObject({ id: z.string(), type: z.string(), handle: z.string() }))
	.max(100, 'Use up to 100 fields') as z.ZodType<FormField[]>;

export const formSchema = z
	.strictObject({
		id: z.string().regex(formIdPattern),
		title: z.string().min(1),
		fields: fieldsSchema.default([]),
		settings: settingsSchema.default(newSettings),
	})
	.superRefine((form, context) => {
		// Written by hand. The site must not get a form that cannot be checked.
		for (const { handle, message } of checkForm(form)) {
			context.addIssue({ code: 'custom', path: handle.split('.'), message });
		}
	});

interface FormContents {
	title: string;
	fields: FormField[];
	settings: FormSettings;
}
export interface Form extends FormContents {
	id: string;
	handle: string;
	version: string;
	modified: number;
}

const folderOf = (root: string, handle: string) => join(root, AREA, handle);
const pathOf = (root: string, handle: string) => join(folderOf(root, handle), FILE);
const serialize = (id: string, { title, fields, settings }: FormContents) =>
	stringify({ id, title, fields, settings });

/** Undefined for an unknown or a malformed name. */
async function readForm(
	root: string,
	handle: string,
	read: typeof readYaml = readYaml,
): Promise<Form | undefined> {
	if (!isFormHandle(handle)) return undefined;
	const file = await read(pathOf(root, handle), formSchema);
	return file && { ...file.data, handle, version: file.version, modified: file.modified };
}

export async function requireForm(root: string, handle: string): Promise<Form> {
	const form = await readForm(root, handle);
	if (!form) throw new FormNotFoundError('No such form');
	return form;
}

/** One broken file must not hide the other forms. */
export async function listForms(root: string): Promise<Form[]> {
	const forms = await Promise.all(
		(await listFiles(join(root, AREA))).map((name) =>
			readForm(root, name, readYamlCached).catch((error) => void logError(error)),
		),
	);
	return forms
		.filter((form) => form !== undefined)
		.sort((a, b) => a.title.localeCompare(b.title, 'en'));
}

/** What `checkFields` works with. Expects fields without mistakes. */
export const parsedFields = (fields: readonly FormField[]): Field[] =>
	fields.map((field) => fieldSchema.parse(asRaw(field)));

/** Mistakes of one field by the names of its settings, such as `options.0.label`. */
function fieldErrors(field: FormField): FieldError[] {
	if (!isFormType(field.type)) {
		return [{ handle: 'type', message: `A form cannot have fields of the type “${field.type}”.` }];
	}
	const { settings } = formTypes[field.type];
	const errors = Object.keys(field)
		.filter((name) => field[name] !== undefined && !settings.has(name))
		.map((name) => ({ handle: name, message: `This field has no setting “${name}”.` }));
	if (field.handle === 'constructor') {
		errors.push({ handle: 'handle', message: 'Choose another handle' });
	}
	if (field.label?.trim() === '') errors.push({ handle: 'label', message: 'Label is required' });
	const { success, error } = fieldSchema.safeParse(asRaw(field));
	if (success) return errors;
	for (const { path, message } of error.issues) {
		// An error of the whole field is about its limits.
		const handle = path.join('.') || (field.type.startsWith('text') ? 'max_length' : 'max');
		if (!errors.some((one) => one.handle === handle)) errors.push({ handle, message });
	}
	return errors;
}

const ordinals = [
	'first',
	'second',
	'third',
	'fourth',
	'fifth',
	'sixth',
	'seventh',
	'eighth',
	'ninth',
];
const hasReplyField = (fields: readonly FormField[], reply: string) =>
	fields.some(({ id, type }) => id === reply && type === 'email');

/** Mistakes in the fields and in the settings, with names such as `fields.2.handle`. */
export function checkForm({
	fields,
	settings,
}: Pick<FormContents, 'fields' | 'settings'>): FieldError[] {
	const errors: FieldError[] = [];
	const add = (index: number, setting: string, message: string) =>
		errors.push({ handle: `fields.${index}.${setting}`, message });
	const byHandle = new Map(fields.map((field) => [field.handle, field]));

	const checkRules = (index: number, { rules }: RuleGroup) => {
		for (const rule of rules) {
			if (isGroup(rule)) {
				checkRules(index, rule);
				continue;
			}
			const { field, operator, value } = rule;
			if (!byHandle.has(field)) {
				add(index, 'conditions', `A condition uses the field “${field}”, which is not here.`);
			}
			const isList = operator === 'one_of' || operator === 'none_of';
			const needsValue = operator !== 'empty' && operator !== 'not_empty';
			if (needsValue && (value === undefined || value === '' || (isList && isEmpty(value)))) {
				add(index, 'conditions', 'A condition has no value to compare with.');
			}
		}
	};
	const taken = new Set<string>();
	const ids = new Set<string>();
	let isReadable = true;
	fields.forEach((field, index) => {
		const own = fieldErrors(field);
		own.forEach(({ handle, message }) => add(index, handle, message));
		if (!formIdPattern.test(field.id) || ids.has(field.id)) {
			add(index, 'id', 'Every field needs an id of its own: 12 lowercase letters and digits.');
		}
		ids.add(field.id);
		if (taken.has(field.handle)) add(index, 'handle', 'Another field has this handle');
		taken.add(field.handle);
		if (own.some(({ handle }) => handle.startsWith('conditions'))) {
			isReadable = false;
			return;
		}
		for (const condition of field.conditions ?? []) {
			if (!(formActions as readonly string[]).includes(condition.action)) {
				add(index, 'conditions', 'A form cannot close a field for editing.');
			}
			checkRules(index, condition);
		}
	});
	const loop = isReadable
		? findLoop(
				fields.map((field) => ({ ...field, required: false, section: undefined })),
				[],
			)
		: undefined;
	if (loop) {
		const [first, second] = loop.map((handle) => labelOf(byHandle.get(handle) ?? { handle }));
		const index = fields.findIndex(
			({ handle, conditions }) =>
				handle === loop[0] && conditions?.some((one) => sourcesOf(one).includes(loop[1]!)),
		);
		const message =
			loop.length === 2
				? `${first} depends on itself.`
				: `${first} depends on ${second}, which already depends on ${first}.`;
		add(index, 'conditions', message);
	}
	const { enabled, recipients, reply_to, subject } = settings.notifications;
	const place = 'settings.notifications';
	if (enabled && recipients.length === 0) {
		errors.push({ handle: `${place}.recipients`, message: 'Add a recipient' });
	}
	const wrong = recipients.findIndex((address) => !z.email().safeParse(address).success);
	if (wrong >= 0) {
		const which = recipients.length === 1 ? 'the' : `the ${ordinals[wrong] ?? `${wrong + 1}th`}`;
		const message = `Complete ${which} email address or remove it.`;
		errors.push({ handle: `${place}.recipients`, message });
	}
	// Without letters nobody replies, so then the field may go.
	if (enabled && reply_to !== undefined && !hasReplyField(fields, reply_to)) {
		errors.push({
			handle: `${place}.reply_to`,
			message: 'Replies go to an Email field that is not here any more. Choose another one.',
		});
	}
	const unknown = [...(subject ?? '').matchAll(/\{([^{}]*)\}/g)].find(
		([, name]) => !(subjectParts as readonly string[]).includes(name!),
	);
	if (unknown) {
		errors.push({
			handle: `${place}.subject`,
			message: `${unknown[0]} does not work here: answers are not sent by email. Use {form} or {number}.`,
		});
	}
	return errors;
}

/** A browser counts steps from the minimum, and it refuses what does not fit. */
function stepError(field: FormField, value: unknown): string | undefined {
	const { step, min } = field as { step?: number; min?: number };
	if (typeof value !== 'number' || !step) return undefined;
	const steps = (value - (min ?? 0)) / step;
	// 0.3 / 0.1 is not exactly 3.
	if (Math.abs(steps - Math.round(steps)) < 1e-6) return undefined;
	return `${labelOf(field)} goes in steps of ${step}${min ? `, starting with ${min}` : ''}`;
}

/** Checks answers of a visitor. A field that its conditions hide is not checked. */
export function checkAnswers(
	fields: readonly FormField[],
	values: Record<string, unknown>,
): FieldError[] {
	const parsed = parsedFields(fields);
	const states = statesOf({ fields: parsed }, values);
	const errors = new Map(
		checkFields({ fields: parsed }, values, 'publish').map((error) => [error.handle, error]),
	);
	for (const field of fields) {
		const { handle, error } = field;
		const { hidden = false, required = false } = states.get(handle) ?? {};
		if (field.type === 'number' && !hidden && !errors.has(handle)) {
			const message = stepError(field, values[handle]);
			if (message) errors.set(handle, { handle, message: error ?? message });
		}
		// Off is a value, but it is not what a required tick asks for.
		if (!isTick(field) || !required || values[handle] === true) continue;
		const known = errors.get(handle)?.message;
		const message = error ?? known ?? `${labelOf(field)} is required`;
		errors.set(handle, { handle, message });
	}
	return fields.flatMap(({ handle }) => errors.get(handle) ?? []);
}

function requireCorrect(form: Pick<FormContents, 'fields' | 'settings'>) {
	const errors = checkForm(form);
	if (errors.length > 0) throw new InvalidFieldsError(errors);
}
async function requireFree(root: string, handle: string) {
	const refuse = (message: string) => new InvalidFieldsError([{ handle: 'handle', message }]);
	if (await exists(folderOf(root, handle))) throw refuse('Another form has this handle');
	if (await exists(deletedFolder(root, AREA, handle))) {
		throw refuse('A deleted form has this handle. Restore it or delete it permanently first');
	}
}

/** `copyOf` gives its fields and settings. Its answers stay with it. */
export function createForm(
	root: string,
	{ title, handle, copyOf }: { title: string; handle: string; copyOf?: string | undefined },
): Promise<void> {
	return inWriteQueue(async () => {
		await requireFree(root, handle);
		const source = copyOf === undefined ? undefined : await readForm(root, copyOf);
		if (copyOf !== undefined && !source) {
			throw new InvalidFieldsError([{ handle: 'copyOf', message: 'This form does not exist' }]);
		}
		const { fields = [], settings = newSettings() } = source ?? {};
		await writeFileAtomic(
			pathOf(root, handle),
			serialize(newFormId(), { title, fields, settings }),
		);
	});
}

/**
 * Replaces the fields and the settings in one step. Returns the form as it is now. `check` gets
 * the form as it was, right before it is written.
 */
export function saveForm(
	root: string,
	handle: string,
	next: FormContents & { handle: string },
	seen: string,
	check: (form: Form) => void = () => {},
): Promise<Form> {
	return inWriteQueue(async () => {
		const form = await requireForm(root, handle);
		if (form.version !== seen) throw new FormChangedError('The form changed after it was opened');
		requireCorrect(next);
		check(form);
		const { notifications } = next.settings;
		const { reply_to } = notifications;
		const isLost = reply_to !== undefined && !hasReplyField(next.fields, reply_to);
		const settings = isLost
			? { ...next.settings, notifications: { ...notifications, reply_to: undefined } }
			: next.settings;
		const text = serialize(form.id, { ...next, settings });
		if (next.handle === handle) await writeFileAtomic(pathOf(root, handle), text);
		else {
			await requireFree(root, next.handle);
			await rename(folderOf(root, handle), folderOf(root, next.handle));
			try {
				await writeFileAtomic(pathOf(root, next.handle), text);
			} catch (error) {
				await rename(folderOf(root, next.handle), folderOf(root, handle));
				throw error;
			}
		}
		return requireForm(root, next.handle);
	});
}

/** `check` runs in the queue, right before the deletion. */
export function deleteForm(
	root: string,
	handle: string,
	by: string,
	check: (form: Form) => Promise<void>,
): Promise<void> {
	return inWriteQueue(async () => {
		await check(await requireForm(root, handle));
		await deleteFolder(root, AREA, handle, by);
	});
}

/**
 * Deletes what people sent longer ago than the form keeps it. In the queue, so that a longer
 * period that is being saved counts already. A form in Deleted waits until it is back or gone.
 */
export const expireSubmissions = (
	root: string,
	expire: (form: string, settings: FormSettings) => void,
): Promise<void> =>
	inWriteQueue(async () => {
		for (const { id, settings } of await listForms(root)) expire(id, settings);
	});

type DeletedForm = Deleted & Pick<Form, 'id' | 'handle' | 'title'>;

async function readDeletedForm(root: string, handle: string): Promise<DeletedForm | undefined> {
	if (!isFormHandle(handle)) return undefined;
	const note = await readDeletedFolder(root, AREA, handle);
	const file = note && (await readYaml(join(deletedFolder(root, AREA, handle), FILE), formSchema));
	return file && { id: file.data.id, handle, title: file.data.title, ...note };
}
export const listDeletedForms = async (root: string): Promise<DeletedForm[]> =>
	listDeleted(await listFiles(trashOf(root, AREA)), (name) => readDeletedForm(root, name));

async function requireDeleted(root: string, handle: string): Promise<DeletedForm> {
	const form = await readDeletedForm(root, handle);
	if (!form) throw new FormNotFoundError('No such form');
	return form;
}
export function restoreForm(root: string, handle: string): Promise<void> {
	return inWriteQueue(async () => {
		await requireDeleted(root, handle);
		if (await exists(folderOf(root, handle))) {
			throw new KeyTakenError('Another form has this handle');
		}
		await restoreFolder(root, AREA, handle);
	});
}
/** `forget` removes what people sent: nobody can open it without the form. */
export function eraseForm(
	root: string,
	handle: string,
	forget: (id: string) => void,
): Promise<void> {
	return inWriteQueue(async () => {
		const { id } = await requireDeleted(root, handle);
		await eraseFolder(root, AREA, handle);
		forget(id);
	});
}
export const cleanDeletedForms = (
	root: string,
	forget: (id: string) => void,
	now = Date.now(),
): Promise<void> =>
	inWriteQueue(async () => {
		// Also those whose time is over, so not `listDeletedForms`.
		const kept = async () => {
			const ids = new Map<string, string>();
			for (const name of await listFiles(trashOf(root, AREA))) {
				if (!isFormHandle(name)) continue;
				const path = join(deletedFolder(root, AREA, name), FILE);
				const file = await readYaml(path, formSchema).catch(logError);
				if (file) ids.set(name, file.data.id);
			}
			return ids;
		};
		const before = await kept();
		await cleanFolders(root, AREA, now);
		for (const [name, id] of before) {
			if (!(await exists(deletedFolder(root, AREA, name)))) forget(id);
		}
	});

/** Deleted forms once a day, what people sent every hour: the settings of a form name the day. */
export function registerFormsCleanup(
	cleanup: Cleanup,
	{ root }: Project,
	submissions: {
		forget: (id: string) => void;
		expire: (form: string, settings: FormSettings) => void;
	},
) {
	cleanup.daily(() => cleanDeletedForms(root, submissions.forget));
	cleanup.hourly(() => expireSubmissions(root, submissions.expire));
}
