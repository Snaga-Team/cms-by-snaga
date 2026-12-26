import { tick } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';
import type * as Y from 'yjs';
import {
	hasElement,
	isLocalPage,
	labelOfPath,
	LOCAL,
	localPage,
	nodeAt,
	partsOf,
	readPath,
} from '../../composition.ts';
import {
	hasOwnLayout,
	originOnlyIn,
	propStatuses,
	showPage,
	waitingTexts,
	workLeft,
	type PropStatus,
} from '../../translated-page.ts';
import { statesOf } from '../../conditions.ts';
import { isLayoutField, sectionOf, type Tab } from '../../field-types.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { Field } from '../../server/blueprints/blueprint-schema.ts';
import type { EntryVersions, TermName } from '../../server/content/content-types.ts';
import type { EntryName, RelatedChoices } from '../../server/content/related-types.ts';
import { apiAs, type ApiResult, type FieldError } from '../api.ts';
import { changesOf, rebase, same, showValue, type Names, type Values } from '../../merge.ts';
import { collectionName } from '../../relations.ts';
import { isEmpty } from '../../is-empty.ts';
import { languageName } from '../../language-names.ts';

/** What the form needs to know. The view of an entry and the one of a global set have it. */
export interface DraftView extends EntryVersions, RelatedChoices {
	locale: string;
	originLocale: string;
	fields: Field[];
	/** Undefined for a form without tabs. */
	tabs?: Tab[] | undefined;
	choices: Record<string, TermName[]> | undefined;
	may: { edit: boolean };
}

export const workingCopy = ({ draft, live }: EntryVersions): Values => draft ?? live ?? {};
/** One notification about the file, the last one. */
export const CHANGED = 'file-changed';
export const localeName = languageName;

/** A formatted text that several people edit, with the history of this person. */
export interface SharedEditing {
	fragment: Y.XmlFragment;
	undo: Y.UndoManager;
}

/** For a thing whose fields depend on its values, such as a menu. */
export interface Options {
	fieldsOf?: (values: Values) => Field[];
	/** Brings the control of the field to the screen. */
	reveal?: (handle: string) => void;
	/** Tells people a value. Undefined: as any other. */
	show?: (handle: string, values: Values) => string | undefined;
	/** Opens a menu next to the page that shows it. */
	editMenu?: (handle: string) => void;
}

/**
 * A draft that a person edits: what they typed, what the server has, and what happens when the file
 * changes meanwhile. The parent makes a new one for another thing or locale.
 */
export class DraftForm<Address extends string = string> {
	readonly locale: string;
	readonly originName: string;
	readonly isTranslation: boolean;
	mayEdit = $state(false);
	/** Someone else edits it now, so this person only looks. */
	isHeld = $state(false);
	/** False until the form knows what others have done with the draft. */
	ready = $state(true);
	protected readonly path: Address;
	readonly #viewFields: Field[];
	tabs = $state.raw<Tab[]>([]);
	readonly entryChoices: EntryName[];
	readonly peopleChoices: RelatedChoices['peopleChoices'];
	readonly menuChoices: RelatedChoices['menuChoices'];
	readonly formChoices: RelatedChoices['formChoices'];
	readonly collectionChoices: RelatedChoices['collectionChoices'];
	readonly sectionChoices: RelatedChoices['sectionChoices'];
	readonly editMenu: Options['editMenu'];
	readonly #options: Options;

	/** The thing as the server last gave it, and the same with the edits of the person. */
	stored = $state.raw<EntryVersions>()!;
	values = $state<Values>({});
	/** Values of the origin that outdated translations were found right for, by field. */
	kept = $state.raw<Values>({});
	/** A newer version on the disk that clashes with the edits. Saving waits for a choice. */
	newer = $state.raw<EntryVersions>();
	comparing = $state(false);

	/** Descriptions of all files and terms met so far, by id. */
	files = $state.raw<Record<string, AssetRow>>({});
	terms = $state.raw<Record<string, TermName>>({});
	choices = $state.raw<DraftView['choices']>();
	/** By id. One without a name is closed to this person or gone. */
	related = $state.raw<Record<string, { name: string | undefined; note?: string }>>({});
	/** Handle of the open tab. */
	tab = $state('');

	saving = $state(false);
	protected savedOnce = $state(false);
	errors = $state.raw<FieldError[]>([]);
	failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();

	constructor(view: DraftView, path: Address, options: Options = {}) {
		this.locale = view.locale;
		this.originName = localeName(view.originLocale);
		this.isTranslation = view.locale !== view.originLocale;
		this.#viewFields = view.fields;
		this.tabs = view.tabs ?? [];
		this.tab = this.tabs[0]?.handle ?? '';
		this.entryChoices = view.entryChoices;
		this.peopleChoices = view.peopleChoices;
		this.menuChoices = view.menuChoices;
		this.formChoices = view.formChoices;
		this.collectionChoices = view.collectionChoices;
		this.sectionChoices = view.sectionChoices;
		this.#options = options;
		this.editMenu = options.editMenu;
		this.mayEdit = view.may.edit;
		this.path = path;
		this.stored = view;
		this.values = { ...workingCopy(view) };
		this.choices = view.choices;
		this.learnTerms(Object.values(view.choices ?? {}).flat());
		this.#learnRelated(view.entryChoices, view.peopleChoices ?? []);
		this.learn(view);
	}

	readonly fields = $derived.by(() => this.#options.fieldsOf?.(this.values) ?? this.#viewFields);
	readonly origin = $derived(this.stored.origin);
	readonly names = $derived.by((): Names => {
		const related = Object.entries(this.related).map(([id, { name, note }]) => [
			id,
			{ name: name ?? (note ? `Closed entry in ${note}` : 'Unknown person') },
		]);
		const forms = (this.formChoices ?? []).map(({ id, title }) => [id, { name: title }]);
		const collections = this.collectionChoices.map(({ handle, title }) => [
			collectionName(handle),
			{ name: title },
		]);
		return {
			...this.files,
			...this.terms,
			...Object.fromEntries(related),
			...Object.fromEntries(forms),
			...Object.fromEntries(collections),
		};
	});
	/** With what a translation takes from the origin, as the site shows it. */
	readonly shown = $derived.by((): Values => this.asShown(this.values));
	protected asShown(values: Values): Values {
		if (!this.isTranslation) return values;
		const taken = this.fields.flatMap((field) => {
			const { handle } = field;
			const source = this.origin?.[handle];
			if (this.isLocked(field) || isEmpty(values[handle])) return [[handle, source]];
			if (field.type !== 'visual_editor') return [];
			return [[handle, showPage(values[handle], source, originOnlyIn(field.components))]];
		});
		return { ...values, ...Object.fromEntries(taken) };
	}
	/** The element is on the page, whichever language its layout comes from. */
	has = (path: string, values: Values = this.values): boolean =>
		partsOf(path).id === undefined || hasElement(this.asShown(values), path);
	/** Conditions follow what is typed right now, by the same rules as on the server. */
	readonly states = $derived(statesOf({ fields: this.fields, tabs: this.tabs }, this.shown));
	/** The elements of a page are edited on the page itself, so they are not among the fields. */
	onCanvas = $state(false);
	fieldsIn = (section: string) =>
		this.fields.filter(
			(field) =>
				sectionOf(this.tabs, field) === section &&
				// They have their own place, next to the publishing.
				!isLayoutField(field) &&
				!this.states.get(field.handle)?.hidden &&
				!(this.onCanvas && field.type === 'visual_editor'),
		);
	/** A tab with nothing to show is not there. */
	readonly openTabs = $derived(
		this.tabs.filter(({ sections }) =>
			sections.some(({ handle }) => this.fieldsIn(handle).length > 0),
		),
	);
	readonly base = $derived(workingCopy(this.stored));
	readonly dirty = $derived(
		Object.keys(changesOf(this.base, this.values)).length > 0 || Object.keys(this.kept).length > 0,
	);
	readonly theirs = $derived(this.newer && workingCopy(this.newer));
	readonly conflicts = $derived(
		this.theirs ? rebase(this.base, this.values, this.theirs).conflicts : [],
	);
	/** What is left to translate or to check. */
	readonly todo = $derived.by(() =>
		this.isTranslation
			? workLeft(this.fields, {
					values: this.values,
					origin: this.origin,
					outdated: this.#isLate,
					copied: this.isCopied,
					hidden: (handle) => this.states.get(handle)?.hidden === true,
				}).map(({ path, state }) => ({
					handle: path,
					label: this.labelOf(path),
					state: state === 'outdated' ? 'Outdated' : 'Missing',
				}))
			: [],
	);
	#isLate = (path: string) => this.isOutdated(path) && !(path in this.kept);
	/** What the texts of pages are in this language, by the path of the element. */
	readonly translated = $derived.by((): ReadonlyMap<string, PropStatus[]> => {
		const all = new Map<string, PropStatus[]>();
		if (!this.isTranslation) return all;
		for (const field of this.fields) {
			if (field.type !== 'visual_editor' || this.isLocked(field)) continue;
			const { handle } = field;
			for (const status of propStatuses(field, {
				value: this.values[handle],
				origin: this.origin?.[handle],
				outdated: (name) => this.#isLate(`${handle}.${name}`),
				copied: (name) => this.isCopied(`${handle}.${name}`),
			})) {
				const path = `${handle}.${status.id}`;
				all.set(path, [...(all.get(path) ?? []), status]);
			}
		}
		return all;
	});
	/** The text came into a separate layout from the origin, and nobody has translated it since. */
	isCopied = (path: string): boolean => {
		const { field } = partsOf(path);
		const value = this.read(path);
		if (!hasOwnLayout(this.values[field]) || isEmpty(value) || path in this.kept) return false;
		return hasOwnLayout(this.base[field])
			? this.stored.copied.includes(path) && same(value, this.read(path, this.base))
			: isEmpty(this.read(path, this.base)) && same(value, this.originAt(path));
	};
	/** Where `nextIssue` led last: an element may lack several texts. */
	#issue: string | undefined;
	/** The next one after what is chosen, and after the last one the first. */
	nextIssue(selected: string | undefined) {
		const paths = this.todo.map(({ handle }) => handle);
		const isIn = (path: string) => `${path}.`.startsWith(`${selected}.`);
		const elements = [...this.translated.keys()];
		const placeOf = (path: string) => elements.indexOf(path.split('.').slice(0, 2).join('.'));
		const last = this.#issue !== undefined && isIn(this.#issue) ? paths.indexOf(this.#issue) : -1;
		const next =
			last >= 0
				? paths[last + 1]
				: (paths.find(isIn) ??
					paths.find((path) => selected !== undefined && placeOf(path) > placeOf(selected)));
		this.#issue = next ?? paths[0];
		if (this.#issue !== undefined) void this.focusField(this.#issue);
	}
	/** Texts without an element: the origin has removed it, or a separate layout is gone. */
	readonly waiting = $derived.by(() =>
		this.isTranslation
			? this.fields.flatMap(({ handle, type }) =>
					type === 'visual_editor'
						? waitingTexts(this.values[handle], this.origin?.[handle]).map((one) => ({
								...one,
								handle,
							}))
						: [],
				)
			: [],
	);
	/** The person does not need the text any more. */
	forget({ handle, id, prop }: { handle: string; id: string; prop: string }) {
		const page: unknown = $state.snapshot(this.values[handle]);
		if (!isLocalPage(page)) return;
		const element = page[LOCAL][id];
		const props = Object.entries(element?.props ?? {}).filter(([name]) => name !== prop);
		this.set(
			handle,
			localPage({ ...page[LOCAL], [id]: { ...element, props: Object.fromEntries(props) } }),
		);
	}
	readonly status = $derived.by((): string => {
		if (!this.mayEdit) return 'Read only';
		if (this.newer) return 'Saving paused';
		if (this.saving) return 'Saving…';
		if (this.failure) return 'Not saved';
		if (this.dirty) return 'Unsaved changes';
		return this.savedOnce && this.stored.draft ? 'Draft saved' : '';
	});

	learnFiles = (rows: AssetRow[]) => {
		this.files = { ...this.files, ...Object.fromEntries(rows.map((row) => [row.id, row])) };
	};
	learnTerms(rows: TermName[]) {
		this.terms = { ...this.terms, ...Object.fromEntries(rows.map((row) => [row.id, row])) };
	}
	#learnRelated(entries: EntryName[], people: { id: string; name: string | undefined }[]) {
		this.related = {
			...this.related,
			...Object.fromEntries([
				...entries.map(({ id, title, collection }) => [id, { name: title, note: collection }]),
				...people.map(({ id, name }) => [id, { name }]),
			]),
		};
	}
	/** Entries that a field found or asked about. */
	learnEntries = (entries: EntryName[]) => this.#learnRelated(entries, []);
	protected learn({
		files,
		terms,
		entries,
		people,
	}: Pick<EntryVersions, 'files' | 'terms' | 'entries' | 'people'>) {
		this.#learnRelated(entries, people);
		this.learnFiles(files);
		this.learnTerms(terms);
	}
	addTerm = (taxonomy: string, term: TermName) => {
		this.learnTerms([term]);
		this.choices = {
			...this.choices,
			[taxonomy]: [...(this.choices?.[taxonomy] ?? []), term],
		};
	};

	/** The field of the form that `billing.city` is in. Names in a menu have a dot of their own. */
	fieldAt = (handle: string) =>
		this.fields.find((one) => handle === one.handle || handle.startsWith(`${one.handle}.`));
	/** The field that supplies a bound property, when it is in this very form. */
	sourceField(handle: string): Field | undefined {
		return this.fieldAt(handle);
	}
	labelOf = (handle: string): string => {
		const field = this.fieldAt(handle);
		if (field?.type !== 'visual_editor' || field.handle === handle) {
			return field?.handle === handle ? field.label : handle;
		}
		return labelOfPath(field, this.shown[field.handle], handle);
	};
	show = (handle: string, values: Values) =>
		this.#options.show?.(handle, values) ??
		showValue(handle in values ? values[handle] : this.read(handle, values), this.names);
	/** The value of a field, or of an element of a page. */
	read = (path: string, values: Values = this.values): unknown =>
		this.fieldAt(path)?.type === 'visual_editor' ? readPath(values, path) : values[path];
	isLocked = ({ localizable }: { localizable: boolean }) => this.isTranslation && !localizable;
	/** The same for a value of an element, by its path. */
	isOriginOnly = (path: string): boolean => {
		const { field: handle, id, prop } = partsOf(path);
		const field = this.isTranslation && this.fieldAt(handle);
		if (!field || field.type !== 'visual_editor' || id === undefined) return false;
		const node = nodeAt(this.origin?.[handle], id);
		return node !== undefined && originOnlyIn(field.components)(node.component, prop ?? '');
	};
	/** What the origin says there. */
	originAt = (path: string): unknown => this.origin && this.read(path, this.origin);
	/** The elements are those of the origin, in their order. */
	follows = (handle: string) => this.isTranslation && !hasOwnLayout(this.values[handle]);
	/** Outdated until the check is saved. An empty field takes the origin as it is. */
	isOutdated = (handle: string) =>
		handle in this.stored.outdated && !same(this.read(handle), undefined);

	keep(handle: string, on: boolean) {
		const { [handle]: _, ...rest } = this.kept;
		this.kept = on ? { ...rest, [handle]: this.originAt(handle) ?? null } : rest;
		// The pressed button is gone.
		void this.focusField(handle);
	}
	/** For an editor that has to know what each person has typed. */
	sharedText(_handle: string): SharedEditing | undefined {
		return undefined;
	}
	/** An edit of the person. */
	set(handle: string, value: unknown) {
		this.values[handle] = value;
	}
	inherit(handle: string) {
		// A separate layout has nothing behind an empty value.
		const isCopy = handle.includes('.') && !this.follows(partsOf(handle).field);
		this.set(handle, isCopy ? $state.snapshot(this.originAt(handle)) : undefined);
		void this.focusField(handle);
	}

	/** Elements whose values are open in the form, by path, and open sections, by handle. */
	readonly opened = new SvelteSet<string>();

	/** Puts the control on the screen. Returns it, and the focus stays where it is. */
	async reveal(handle: string): Promise<HTMLElement | null> {
		const field = this.fieldAt(handle);
		const section = field && sectionOf(this.tabs, field);
		const tab = this.tabs.find(({ sections }) => sections.some((one) => one.handle === section));
		// The fields of the sidebar are always on the screen.
		if (tab && !document.getElementById(`field-${handle}`)) this.tab = tab.handle;
		const { id } = partsOf(handle);
		if (id !== undefined) this.opened.add(`${field?.handle}.${id}`);
		if (section) this.opened.add(section);
		await tick();
		const control = (name: string | undefined) => document.getElementById(`field-${name}`);
		// A form shows only the element of a page, and a field may be in a row that is gone.
		return control(handle) ?? control(`${field?.handle}.${id}`) ?? control(field?.handle);
	}
	async focusField(handle: string | undefined) {
		if (!handle) return;
		this.#options.reveal?.(handle);
		(await this.reveal(handle))?.focus();
	}

	/** True when everything typed so far is on the server. */
	async save(attempt = 1, seenOrigin = this.stored.origin): Promise<boolean> {
		if (!this.mayEdit || this.newer || (this.saving && attempt === 1)) return false;
		if (!this.dirty) {
			this.failure = undefined;
			return true;
		}
		this.saving = true;
		const sent = $state.snapshot(this.values);
		const checked = this.kept;
		const changes = changesOf(this.base, sent);
		const translated = Object.keys(changes).map((handle) => [handle, seenOrigin?.[handle] ?? null]);
		const result = await apiAs<EntryVersions>('PUT', this.path, {
			locale: this.locale,
			changes,
			seen: this.stored.seen,
			...(seenOrigin && { origin: { ...Object.fromEntries(translated), ...checked } }),
		});
		if (result.ok) {
			this.learn(result.data);
			this.kept = Object.fromEntries(
				Object.entries(this.kept).filter(([handle]) => !(handle in checked)),
			);
			// What was typed while the request was running stays as a new edit.
			this.values = rebase(sent, $state.snapshot(this.values), workingCopy(result.data)).values;
			this.stored = result.data;
			this.errors = [];
			this.failure = undefined;
			this.saving = false;
			this.savedOnce = true;
			return !this.dirty;
		}
		const { current } = (result.details ?? {}) as { current?: EntryVersions };
		if (result.status === 409 && current) {
			this.learn(current);
			if (!current.state) {
				// Nothing is left to merge with. All fields become edits, so nothing typed is lost.
				this.stored = current;
				this.failure = {
					...result,
					message: 'The file was removed. Save again to create it anew.',
				};
				this.saving = false;
				return false;
			}
			const merged = rebase(this.base, $state.snapshot(this.values), workingCopy(current));
			if (merged.conflicts.length === 0 && attempt < 5) {
				this.stored = current;
				this.values = merged.values;
				toast('File changed on disk', {
					id: CHANGED,
					description: 'Your edits were added to the new version.',
				});
				if (this.dirty) return this.save(attempt + 1, seenOrigin);
				this.saving = false;
				return true;
			}
			this.newer = current;
			toast('File changed on disk', {
				id: CHANGED,
				description: 'Your edits are safe. Saving is paused.',
				action: { label: 'Compare', onClick: () => (this.comparing = true) },
			});
		} else {
			this.errors = result.errors;
			this.failure = result;
			void this.focusField(result.errors[0]?.handle);
		}
		this.saving = false;
		return false;
	}

	resolve = async (takeTheirs: string[]) => {
		if (!this.newer || !this.theirs) return;
		this.dismissNotice();
		const { theirs } = this;
		const merged = rebase(this.base, $state.snapshot(this.values), theirs).values;
		for (const handle of takeTheirs) merged[handle] = theirs[handle];
		this.stored = this.newer;
		this.values = merged;
		this.newer = undefined;
		await this.save();
	};

	/** The server has a newer version than the form. The edits stay on top of it. */
	refresh = (current: EntryVersions) => {
		this.learn(current);
		this.values = rebase(this.base, $state.snapshot(this.values), workingCopy(current)).values;
		this.stored = current;
	};
	/** The same after a time in which others could edit it: a clash waits for a choice. */
	meet(current: EntryVersions) {
		const theirs = workingCopy(current);
		const { conflicts } = rebase(this.base, $state.snapshot(this.values), theirs);
		if (conflicts.length === 0) return this.refresh(current);
		this.learn(current);
		this.newer = current;
	}
	/** Forgets the edits and shows `current`. */
	reset(current: EntryVersions) {
		this.learn(current);
		this.stored = current;
		this.values = { ...workingCopy(current) };
		this.kept = {};
		this.errors = [];
		this.failure = undefined;
		this.newer = undefined;
		this.savedOnce = false;
		this.dismissNotice();
	}

	/** Ctrl+S or Cmd+S. */
	onkeydown = (event: KeyboardEvent) => {
		if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
		// The physical key as well: other layouts give another letter.
		if (event.key.toLowerCase() !== 's' && event.code !== 'KeyS') return;
		event.preventDefault();
		if (!event.repeat) void this.save();
	};

	dismissNotice = () => void toast.dismiss(CHANGED);
}
