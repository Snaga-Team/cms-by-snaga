import type { Gaze } from '../../preview/messages.ts';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import * as Y from 'yjs';
import { type Arrangement, type Change } from '../../arrangement.ts';
import {
	hasElement,
	isLocalPage,
	isComposition,
	nodeAt,
	own,
	partsOf,
	readPath,
	writePath,
} from '../../composition.ts';
import { isTooDeep, NESTED_TOO_DEEPLY } from '../../structure.ts';
import { arrangePage, nodesToArrange, originOnlyName } from '../../translated-page.ts';
import { changesOf, rebase, same, type Values } from '../../merge.ts';
import { isEmpty } from '../../is-empty.ts';
import { decodeUpdate, encodeUpdate, SharedText, textKind } from '../../shared-text.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import { EntryConflictError, EntryNotFoundError } from '../content/entry-errors.ts';
import { originOf, readEntry, requireNames } from '../content/entry-files.ts';
import type { Entry, EntryRef, Project, SeenVersions } from '../content/entry-types.ts';
import { saveDraft } from '../content/drafts.ts';
import { basesOf, inherit, originOnly, withoutBases } from '../content/translations.ts';
import { policyErrors, stylesIn, themeOf } from '../styles/shared-styles.ts';
import { styleProblem } from '../styles/styles.ts';
import type { Activity, Look } from './working-copies-types.ts';

export type Deed = Pick<Activity, 'kind' | 'path' | 'label'>;

/** One open form. */
export interface Client {
	id: string;
	user: { id: string; name: string };
	look: Look;
	/** Lists of people that are in the queue already. They are made when their turn comes. */
	waiting: Set<'people' | 'gazes'>;
	gaze: Gaze;
	/** `make` runs only if the person may still see the entry, with what they may see now. */
	send: (make: (access: Access) => Promise<CopyEvent> | CopyEvent) => void;
	/** Ends the connection after what is already on the way. */
	end: () => void;
}
export type CopyEvent = [name: string, data: object];

interface Edits {
	/** What happens to the elements of a page. It comes before the values. */
	arrangements: Arrangement[];
	texts: { handle: string; update: string }[];
	/**
	 * Other fields, or `<field>.<element>.<value>` for one value of an element. `was`: what the
	 * person saw before the edit. `null`: empty.
	 */
	values: { handle: string; value: unknown; was: unknown }[];
	/**
	 * For a translation: the values of the origin that edited fields were made from. A text of a page
	 * has a path for its name, here and in `keep`.
	 */
	origins: Values;
	/** Outdated fields found still right, with that value of the origin. */
	keep: Values;
	unkeep: string[];
}

/** What people have done with an entry in one locale since the last Save draft. */
export interface WorkingCopy {
	readonly ref: EntryRef;
	/** New when old edits can no longer be merged, for example after the type of a field changed. */
	id: string;
	/** Grows with every change. */
	rev: number;
	/** Time of the last edit. */
	changed: number | undefined;
	/** The files that the copy is based on. */
	entry: Entry | undefined;
	base: Values;
	/** Newer files that clash with the edits. Saving waits for a choice. */
	newer: Entry | undefined;
	fields: Field[];
	texts: Map<string, SharedText>;
	/** Edited fields that are not texts, `null` for a cleared one. */
	values: Values;
	origins: Values;
	keep: Values;
	/** Ids of the last arrangements: the same request can come again. */
	arranged: string[];
	clients: Set<Client>;
	/** The entry was deleted. */
	gone: boolean;
}

export interface EditResult {
	/** Edits made over a value that is no longer there, which stays as it is. */
	conflicts: string[];
	/** Edits of elements that someone has removed. */
	gone: string[];
	/** Fields whose elements have changed places. */
	fields: string[];
	/** By the id of the arrangement: what it has done here, after everything others did before it. */
	changes: Record<string, Change[]>;
	/** By the id of the arrangement: why nothing has moved. */
	refused: Record<string, string>;
}

/** Throws when the person may not turn `before` into `after`. */
export type Guard = (fields: Field[], before: Values, after: Values) => void;

/** The text in the request does not belong to this copy. */
export class CopyChangedError extends Error {
	override name = 'CopyChangedError';
}

/** The list of what people did is for this session. Git has the history. */
const LOGGED = 100;
/** Someone who comes back sooner has not really left. */
const ABSENCE = 10 * 60_000;

/** More arrangements than anyone can have on the way at once. */
const REMEMBERED = 200;

interface Row {
	id: string;
	rev: number;
	changed: number | undefined;
	entry: Entry | undefined;
	texts: Record<string, { kind: SharedText['kind']; state: string }>;
	values: Values;
	origins: Values;
	keep: Values;
	/** Older rows do not have it. */
	arranged?: string[];
}

const dataOf = (entry: Entry | undefined): Values => {
	const data = (entry?.draft ?? entry?.live)?.data;
	return data ? withoutBases(data) : {};
};
const seenIn = (entry: Entry | undefined): SeenVersions => ({
	...(entry?.live && { live: entry.live.version }),
	...(entry?.draft && { draft: entry.draft.version }),
});
const sameFiles = (a: Entry | undefined, b: Entry | undefined) =>
	a?.live?.version === b?.live?.version && a?.draft?.version === b?.draft?.version;

/** Everything as the form shows it. */
export function valuesOf(copy: WorkingCopy): Values {
	const values: Values = { ...copy.base, ...copy.values };
	for (const [handle, text] of copy.texts) values[handle] = text.valueOver(copy.base[handle]);
	return Object.fromEntries(
		Object.entries(values).filter(([, value]) => value !== undefined && value !== null),
	);
}
const unsavedIn = (copy: WorkingCopy) => changesOf(copy.base, valuesOf(copy));
const isClean = (copy: WorkingCopy) =>
	Object.keys(unsavedIn(copy)).length === 0 && Object.keys(copy.keep).length === 0;

/** Fields whose text is edited together. */
const kindsIn = (fields: Field[], values: Values) =>
	new Map(
		fields.flatMap((field) => {
			const kind = textKind(field, values[field.handle]);
			return kind ? [[field.handle, kind] as const] : [];
		}),
	);

const fits = ({ texts }: WorkingCopy, kinds: ReadonlyMap<string, SharedText['kind']>) =>
	kinds.size === texts.size &&
	[...kinds].every(([handle, kind]) => texts.get(handle)?.kind === kind);

/** The element is still on the page, and its component has such a value. `values`: as shown. */
function hasPlace(fields: Field[], values: Values, path: string): boolean {
	const { field: handle, id, prop } = partsOf(path);
	if (id === undefined) return true;
	const field = fields.find((one) => one.handle === handle);
	const node = nodeAt(values[handle], id);
	if (field?.type !== 'visual_editor' || !node) return false;
	return own(field.components, node.component)?.fields.some((one) => one.handle === prop) ?? false;
}

function put(copy: WorkingCopy, handle: string, value: unknown) {
	const text = copy.texts.get(handle);
	if (text) {
		if (!same(text.valueOver(copy.base[handle]), value)) text.write(value);
	} else if (same(copy.base[handle], value)) delete copy.values[handle];
	else copy.values[handle] = isEmpty(value) ? null : value;
}

/** Moves the copy to other files, with `values` as the result. */
function settle(copy: WorkingCopy, entry: Entry | undefined, fields: Field[], values: Values) {
	copy.entry = entry;
	copy.newer = undefined;
	copy.fields = fields;
	copy.base = dataOf(entry);
	copy.rev++;
	const kinds = kindsIn(fields, values);
	if (!fits(copy, kinds)) {
		copy.id = randomUUID();
		copy.texts = new Map(
			[...kinds].map(([handle, kind]) => [handle, new SharedText(kind, values[handle])]),
		);
	}
	copy.values = {};
	for (const handle of new Set([
		...Object.keys(copy.base),
		...Object.keys(values),
		...kinds.keys(),
	]))
		put(copy, handle, values[handle]);
}

export type WorkingCopies = ReturnType<typeof createWorkingCopies>;

/**
 * Working copies live in memory while someone has the entry open, and in the database before the
 * person hears that an edit has arrived. So a stopped server loses nothing.
 */
export function createWorkingCopies(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_working_copy (
			collection TEXT NOT NULL,
			entryKey TEXT NOT NULL,
			locale TEXT NOT NULL,
			data TEXT NOT NULL,
			PRIMARY KEY (collection, entryKey, locale)
		) STRICT
	`);
	const isThis = 'collection = ? AND entryKey = ? AND locale = ?';
	const find = database.prepare(`SELECT data FROM snaga_working_copy WHERE ${isThis}`);
	const save = database.prepare('INSERT OR REPLACE INTO snaga_working_copy VALUES (?, ?, ?, ?)');
	const drop = database.prepare(`DELETE FROM snaga_working_copy WHERE ${isThis}`);
	const nameOf = ({ collection, key, locale }: EntryRef) => [collection, key, locale] as const;

	interface Open {
		copy: Promise<WorkingCopy>;
		/** Set when `copy` is ready. */
		ready: WorkingCopy | undefined;
		users: number;
		/** Work with files goes one by one: an older answer of the disk must not come last. */
		last: Promise<unknown>;
	}
	const open = new Map<string, Open>();
	/** By entry, for all of its locales. */
	const logs = new Map<string, Activity[]>();
	let deeds = 0;
	const entryOf = ({ collection, key }: Pick<EntryRef, 'collection' | 'key'>) =>
		`${collection}/${key}/`;
	/** Nobody has the entry open any more. */
	function endLog(ref: EntryRef) {
		const entry = entryOf(ref);
		if (![...open.keys()].some((name) => name.startsWith(entry))) logs.delete(entry);
	}

	function store(copy: WorkingCopy) {
		if (copy.gone) return;
		const { id, rev, changed, entry, texts, values, origins, keep, arranged } = copy;
		const states = [...texts].map(([handle, { kind, doc }]) => [
			handle,
			{ kind, state: encodeUpdate(Y.encodeStateAsUpdate(doc)) },
		]);
		const row = {
			id,
			rev,
			changed,
			entry,
			values,
			origins,
			keep,
			arranged,
			texts: Object.fromEntries(states),
		};
		save.run(...nameOf(copy.ref), JSON.stringify(row satisfies Row));
	}

	async function load(project: Project, ref: EntryRef): Promise<WorkingCopy> {
		const collection = await requireNames(project, ref);
		const { fields } = await readBlueprint(project.root, collection);
		const entry = await readEntry(project, ref);
		const copy: WorkingCopy = {
			ref,
			id: '',
			rev: 0,
			changed: undefined,
			entry,
			base: dataOf(entry),
			newer: undefined,
			fields,
			texts: new Map(),
			values: {},
			origins: {},
			keep: {},
			arranged: [],
			clients: new Set(),
			gone: false,
		};
		const data = find.get(...nameOf(ref))?.data;
		if (data === undefined) {
			settle(copy, entry, fields, copy.base);
			copy.id = randomUUID();
		} else {
			const { texts, ...row } = JSON.parse(String(data)) as Row;
			Object.assign(copy, row, { entry: row.entry, base: dataOf(row.entry) });
			for (const [handle, { kind, state }] of Object.entries(texts)) {
				const text = new SharedText(kind);
				Y.applyUpdate(text.doc, decodeUpdate(state));
				copy.texts.set(handle, text);
			}
			follow(copy, entry, fields);
		}
		store(copy);
		return copy;
	}

	/** Takes what changed on the disk. True when people have to see it. */
	function follow(copy: WorkingCopy, entry: Entry | undefined, fields: Field[]): boolean {
		const mine = valuesOf(copy);
		const isSameForm = fits(copy, kindsIn(fields, mine));
		if (isSameForm && sameFiles(entry, copy.newer ?? copy.entry)) {
			copy.fields = fields;
			return false;
		}
		const { values, conflicts } = rebase(copy.base, mine, dataOf(entry));
		if (entry && conflicts.length > 0) {
			copy.newer = entry;
			copy.fields = fields;
			copy.rev++;
		} else settle(copy, entry, fields, entry ? values : mine);
		store(copy);
		return true;
	}

	/** Runs `action` with the copy, opening it if nobody has. */
	async function acquire(project: Project, ref: EntryRef) {
		const name = nameOf(ref).join('/');
		let opened = open.get(name);
		if (!opened) {
			const next: Open = {
				copy: load(project, ref),
				ready: undefined,
				users: 0,
				last: Promise.resolve(),
			};
			opened = next;
			open.set(name, next);
		}
		const mine = opened;
		mine.users++;
		let released = false;
		const release = () => {
			if (released) return;
			released = true;
			if (--mine.users > 0 || open.get(name) !== mine) return;
			open.delete(name);
			endLog(ref);
			// What nobody has edited is in the files already.
			if (mine.ready && !mine.ready.gone && isClean(mine.ready)) drop.run(...nameOf(ref));
		};
		try {
			const copy = (mine.ready = await mine.copy);
			const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
				const result = mine.last.then(work);
				mine.last = result.catch(() => undefined);
				return result;
			};
			const readDisk = async () => {
				const collection = await requireNames(project, ref);
				const { fields } = await readBlueprint(project.root, collection);
				return follow(copy, await readEntry(project, ref), fields);
			};
			return {
				copy,
				release,
				/** Looks for changes made past this copy. */
				refresh: () => inTurn(async () => !copy.gone && (await readDisk())),
				/** One snapshot of what everyone has done so far. False when it clashes with the disk. */
				save: () =>
					inTurn(async () => {
						for (let attempt = 0; attempt < 5; attempt++) {
							if (copy.gone) throw new EntryNotFoundError('Entry not found');
							await readDisk();
							if (copy.newer) return false;
							const sent = valuesOf(copy);
							const changes = changesOf(copy.base, sent);
							const { keep, origins, entry } = copy;
							if (isClean(copy)) return true;
							const made = Object.entries(origins).filter(
								([handle]) => partsOf(handle).field in changes,
							);
							let saved: Entry;
							try {
								saved = await saveDraft(project, ref, changes, seenIn(entry), {
									...Object.fromEntries(made),
									...keep,
								});
							} catch (error) {
								if (error instanceof EntryConflictError) continue;
								throw error;
							}
							// What was typed during the write stays as a new edit.
							const { values } = rebase(sent, valuesOf(copy), dataOf(saved));
							settle(copy, saved, copy.fields, values);
							const left = unsavedIn(copy);
							const isLeft = ([handle]: [string, unknown]) => partsOf(handle).field in left;
							copy.origins = Object.fromEntries(Object.entries(copy.origins).filter(isLeft));
							const isNew = ([handle, value]: [string, unknown]) =>
								!(handle in keep) || !same(keep[handle], value);
							copy.keep = Object.fromEntries(Object.entries(copy.keep).filter(isNew));
							store(copy);
							return true;
						}
						return false;
					}),
			};
		} catch (error) {
			// The next one tries again.
			open.delete(name);
			release();
			throw error;
		}
	}

	return {
		acquire,

		/** Undefined for a copy that nobody has open. */
		opened: (ref: EntryRef) => open.get(nameOf(ref).join('/'))?.ready,

		/** Everyone who has the entry open, in any locale. */
		peopleOn: ({ collection, key }: Pick<EntryRef, 'collection' | 'key'>) =>
			[...open.values()].flatMap(({ ready }) =>
				ready?.ref.collection === collection && ready.ref.key === key
					? [...ready.clients].map((client) => ({ client, copy: ready }))
					: [],
			),

		/** Somebody has it open, or has left changes in it that are not in the draft. */
		isKept: (ref: EntryRef) =>
			open.has(nameOf(ref).join('/')) || find.get(...nameOf(ref)) !== undefined,

		/** Everyone who has any entry open. */
		everyone: () =>
			[...open.values()].flatMap(({ ready }) =>
				ready ? [...ready.clients].map((client) => ({ client, ref: ready.ref })) : [],
			),

		/** Remembers what someone did. The same thing again only gets a new time. */
		note({ locale, ...entry }: EntryRef, by: Activity['by'], { kind, path, label }: Deed) {
			const log = logs.get(entryOf(entry)) ?? [];
			const time = Date.now();
			const last = log.findLast((one) => one.by.id === by.id);
			if (kind === 'joined' && last && time - last.time < ABSENCE) return;
			const isSame = last?.kind === kind && last.path === path && last.locale === locale;
			const next = {
				id: isSame ? last.id : ++deeds,
				time,
				by: { id: by.id, name: by.name },
				locale,
				kind,
				path,
				label,
			};
			const others = isSame ? log.filter((one) => one !== last) : log;
			logs.set(entryOf(entry), [...others, next].slice(-LOGGED));
		},
		/** In all locales, the oldest first. */
		activityOn: (ref: Pick<EntryRef, 'collection' | 'key'>): readonly Activity[] =>
			logs.get(entryOf(ref)) ?? [],

		/**
		 * Runs without a pause, so edits of several people never mix. `origin`: for a translation, the
		 * values that it is made from.
		 */
		edit(
			project: Project,
			copy: WorkingCopy,
			edits: Edits,
			guard: Guard,
			origin: Values | undefined,
		): EditResult {
			const isTranslation = copy.ref.locale !== originOf(project);
			const locked = originOnly(copy);
			const shown = (values: Values): Values =>
				isTranslation ? inherit(values, origin, locked) : values;
			/** The property has one value for all languages. */
			const isOriginOnly = (path: string) => {
				const { field, id, prop } = partsOf(path);
				const node = isTranslation && id !== undefined && nodeAt(origin?.[field], id);
				return node && locked.has(originOnlyName(field, node.component, prop ?? ''));
			};
			const editable = (handle: string) =>
				copy.fields.some((field) => {
					if (field.handle !== handle || (isTranslation && !field.localizable)) return false;
					return !['unsupported', 'instructions', 'divider'].includes(field.type);
				});
			const updates = edits.texts.map(({ handle, update }) => {
				const text = copy.texts.get(handle);
				if (!text || !editable(handle)) throw new CopyChangedError(handle);
				return { text, update: decodeUpdate(update) };
			});
			const before = valuesOf(copy);
			const whole: Values = {};
			for (const { handle, value } of edits.values) {
				const { field, id } = partsOf(handle);
				if (copy.texts.has(field) || !editable(field) || isOriginOnly(handle)) {
					throw new CopyChangedError(handle);
				}
				if (id === undefined) whole[field] = value;
			}
			const moved: Values = {};
			const changes: EditResult['changes'] = {};
			const refused: EditResult['refused'] = {};
			for (const { id, field: handle, operations } of edits.arrangements) {
				const field = copy.fields.find((one) => one.handle === handle);
				if (field?.type !== 'visual_editor' || !editable(handle)) {
					throw new CopyChangedError(handle);
				}
				if (copy.arranged.includes(id)) continue;
				const now = handle in moved ? moved[handle] : before[handle];
				const isPage = isComposition(now) || (isTranslation && isLocalPage(now));
				if (!isEmpty(now) && !isPage) throw new CopyChangedError(handle);
				const source = isTranslation ? { page: origin?.[handle] } : undefined;
				const pageOf = (value: unknown) =>
					source ? nodesToArrange(value, source.page) : (value ?? []);
				const [problem] = operations.flatMap((one) =>
					one.do === 'style'
						? Object.entries(one.values).flatMap(
								([property, value]) => (value !== null && styleProblem(property, value)) || [],
							)
						: [],
				);
				if (problem) {
					refused[id] = problem;
					continue;
				}
				const outcome = arrangePage(field.components, now, source, operations);
				const saved = [copy.base, copy.entry?.live?.data].map((data) => data?.[handle]);
				const [closed] = policyErrors(
					themeOf(project.root).policies,
					[now, ...saved].map(pageOf).flatMap(stylesIn),
					outcome.refused === undefined ? stylesIn(pageOf(outcome.value)) : [],
				);
				if (outcome.refused !== undefined) refused[id] = outcome.refused;
				// Elements put inside one another one edit at a time could not be saved.
				else if (isTooDeep({ [handle]: outcome.value })) refused[id] = NESTED_TOO_DEEPLY;
				else if (closed) refused[id] = closed;
				else {
					moved[handle] = outcome.value;
					changes[id] = outcome.changes;
				}
			}
			const after = { ...before, ...moved, ...whole };
			for (const { handle, value } of edits.values) {
				const { field, id } = partsOf(handle);
				if (id !== undefined && hasElement(shown(after), handle)) {
					after[field] = writePath(after, handle, value);
				}
			}
			guard(copy.fields, before, after);
			for (const [handle, page] of Object.entries(moved)) put(copy, handle, page);
			copy.arranged = [...copy.arranged, ...Object.keys(changes)].slice(-REMEMBERED);
			for (const { text, update } of updates) Y.applyUpdate(text.doc, update);
			const conflicts: string[] = [];
			const gone: string[] = [];
			for (const { handle, value, was } of edits.values) {
				const values = valuesOf(copy);
				const now = readPath(values, handle);
				if (!hasPlace(copy.fields, shown(values), handle)) gone.push(handle);
				else if (!same(now, was) && !same(now, value)) conflicts.push(handle);
				else put(copy, partsOf(handle).field, writePath(values, handle, value));
			}
			const known = ([handle]: [string, unknown]) =>
				isTranslation && editable(partsOf(handle).field);
			Object.assign(copy.origins, Object.fromEntries(Object.entries(edits.origins).filter(known)));
			Object.assign(copy.keep, Object.fromEntries(Object.entries(edits.keep).filter(known)));
			for (const handle of edits.unkeep) delete copy.keep[handle];
			copy.changed = Date.now();
			copy.rev++;
			store(copy);
			return { conflicts, gone, fields: Object.keys(moved), changes, refused };
		},

		/** After a comparison with the newer files: `take` lists the fields that go back to them. */
		resolve(copy: WorkingCopy, take: string[]) {
			if (!copy.newer) return;
			const theirs = dataOf(copy.newer);
			const { values } = rebase(copy.base, valuesOf(copy), theirs);
			for (const handle of take) values[handle] = theirs[handle];
			settle(copy, copy.newer, copy.fields, values);
			store(copy);
		},

		/** Everyone's unsaved edits give way to the saved draft or to what is on the site. */
		restore(project: Project, copy: WorkingCopy, to: 'draft' | 'live', guard: Guard) {
			const isTranslation = copy.ref.locale !== originOf(project);
			const source = to === 'live' ? copy.entry?.live?.data : undefined;
			const target = source ? withoutBases(source) : copy.base;
			guard(copy.fields, valuesOf(copy), target);
			copy.origins = {};
			copy.keep = {};
			for (const { handle, localizable } of copy.fields) {
				if (!isTranslation || localizable) put(copy, handle, target[handle]);
			}
			if (source && isTranslation) copy.origins = { ...basesOf(source) };
			copy.changed = Date.now();
			copy.rev++;
			store(copy);
		},

		/** The entry was deleted. Another one can get its name one day. */
		remove(ref: EntryRef) {
			const name = nameOf(ref).join('/');
			const copy = open.get(name)?.ready;
			open.delete(name);
			endLog(ref);
			drop.run(...nameOf(ref));
			if (!copy) return;
			copy.gone = true;
			for (const client of copy.clients) {
				client.send(() => ['gone', {}]);
				client.end();
			}
		},
	};
}
