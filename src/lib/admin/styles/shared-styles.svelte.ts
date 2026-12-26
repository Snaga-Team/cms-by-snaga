import { toast } from 'svelte-sonner';
import { sorted } from '../../composition.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { EntryData } from '../../server/content/entry-files.ts';
import type { SeenVersions } from '../../server/content/entry-types.ts';
import type { StyleKind } from '../../server/styles/shared-styles.ts';
import type { StyleReview } from '../../server/styles/style-impact.ts';
import type { StyleLibrary, VariableView } from '../../server/styles/styles-types.ts';
import type { LeaseView } from '../../server/templates/templates-types.ts';
import type { ElementStyles, PartStyles } from '../../styles.ts';
import { valueOfFont, variableIn, type FontValue, type VariableGroup } from '../../theme.ts';
import { api, type FieldError } from '../api.ts';
import { EditorLease } from '../templates/lease.svelte.ts';

/** The page follows the typing, and the server is not asked for every letter. */
const PAUSE = 150;
const textOf = (data: EntryData) => JSON.stringify(sorted(data));

interface Unsaved {
	data: EntryData;
	seen: SeenVersions;
}
/** What the dialog of a variable opens with. */
export interface AskedVariable {
	/** Undefined: a new one. */
	handle?: string;
	group?: VariableGroup;
	value?: string;
	/** Gets the handle of the new one. */
	onmade?: (handle: string) => void;
}

/**
 * One class, base or variable in the hands of a person. Until it is saved, only this person sees it
 * on the page. What is not saved stays in the browser.
 */
export class StyleEdit {
	readonly #shared: SharedStyles;
	readonly #key: string;
	readonly #path: `styles/${StyleKind}/${string}`;
	readonly #refresh: () => void;
	readonly kind: StyleKind;
	readonly handle: string;
	readonly lease: EditorLease;
	data = $state.raw<EntryData>()!;
	#saved = $state.raw<Unsaved>()!;
	errors = $state.raw<FieldError[]>([]);
	saving = $state(false);
	/** Someone has saved it past this person. */
	isBehind = $state(false);
	/** Called once, after the next save. */
	onsaved: (() => void) | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#isClosed = false;

	readonly dirty = $derived.by(() => textOf(this.data) !== textOf(this.#saved.data));
	readonly mayEdit = $derived.by(() => this.lease.view.isMine);

	constructor(
		shared: SharedStyles,
		key: string,
		refresh: () => void,
		kind: StyleKind,
		handle: string,
		view: LeaseView,
	) {
		this.#shared = shared;
		this.#key = key;
		this.#refresh = refresh;
		this.kind = kind;
		this.handle = handle;
		this.#path = `styles/${kind}/${handle}`;
		this.#saved = shared.savedOf(kind, handle);
		this.data = this.#saved.data;
		const kept = localStorage.getItem(key);
		if (kept) {
			const { data, seen } = JSON.parse(kept) as Unsaved;
			this.data = data;
			this.isBehind = textOf(seen as EntryData) !== textOf(this.#saved.seen as EntryData);
			if (this.dirty) toast('Your unsaved changes are back', { id: 'styles' });
		}
		this.lease = new EditorLease(`${this.#path}/lease`, view, (...of) => this.#pass(...of));
		addEventListener('pagehide', this.lease.onpagehide);
		if (this.dirty) this.#try();
	}
	/** It is no longer this person's turn, or it is again. */
	async #pass(next: LeaseView, before: LeaseView) {
		if (next.isMine === before.isMine) return;
		const wasDirty = this.dirty;
		await this.#shared.load();
		const stored = this.#shared.savedOf(this.kind, this.handle);
		if (!wasDirty) this.data = stored.data;
		else if (textOf(stored.seen as EntryData) !== textOf(this.#saved.seen as EntryData)) {
			this.isBehind = true;
		}
		if (!this.isBehind) this.#saved = stored;
		if (next.isMine) {
			toast.success('You can edit now');
			this.#try();
		} else this.#refresh();
	}

	change(data: EntryData) {
		this.data = data;
		this.errors = [];
		this.#keep();
		this.#try();
	}
	/** Of a class, or of one part of a component. */
	partOf = (part: string): PartStyles =>
		this.kind === 'classes'
			? ((this.data.styles as PartStyles | undefined) ?? {})
			: ((this.data.styles as ElementStyles | undefined)?.[part] ?? {});
	setPart(part: string, next: PartStyles) {
		const styles =
			this.kind === 'classes'
				? next
				: { ...(this.data.styles as ElementStyles | undefined), [part]: next };
		this.change({ ...this.data, styles });
	}
	#keep() {
		if (this.dirty) {
			const unsaved: Unsaved = { data: this.data, seen: this.#saved.seen };
			localStorage.setItem(this.#key, JSON.stringify(unsaved));
		} else localStorage.removeItem(this.#key);
	}
	#try() {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(async () => {
			const sent = this.data;
			const result = await api('POST', `${this.#path}/preview`, sent);
			if (this.#isClosed || sent !== this.data) return;
			if (result.ok) {
				// After a reload the browser has only the ids.
				this.#shared.learnFiles(Object.values(result.data.files));
				this.#refresh();
			} else if (result.status === 409) void this.lease.act('hold');
			else if (result.status === 422) this.errors = result.errors;
		}, PAUSE);
	}
	#take(library: StyleLibrary) {
		this.#shared.library = library;
		this.#saved = this.#shared.savedOf(this.kind, this.handle);
		this.isBehind = false;
	}

	/** Undefined when it did not work, and the person has heard why. */
	async review(): Promise<StyleReview | undefined> {
		const result = await api('POST', `${this.#path}/review`, this.data);
		if (result.ok) return result.data;
		if (result.status === 422) this.errors = result.errors;
		toast.error('Unable to check the changes', {
			description: result.errors[0]?.message ?? result.message,
		});
		return undefined;
	}
	save = async (): Promise<boolean> => {
		if (this.saving) return false;
		this.saving = true;
		const { data } = this;
		const { seen } = this.#saved;
		const result = await api('PUT', this.#path, { data, seen });
		this.saving = false;
		if (result.ok) {
			this.#take(result.data);
			this.#keep();
			this.onsaved?.();
			this.onsaved = undefined;
			this.#refresh();
			return true;
		}
		this.#refuse('The draft was not saved', result);
		return false;
	};
	#refuse(title: string, result: Extract<Awaited<ReturnType<typeof api>>, { ok: false }>) {
		const { error, current } = (result.details ?? {}) as { error?: string; current?: StyleLibrary };
		if (error === 'conflict' && current) {
			this.#shared.library = current;
			this.isBehind = true;
		} else if (error === 'not-editor') void this.lease.act('hold');
		if (result.status === 422) this.errors = result.errors;
		toast.error(title, { description: result.errors[0]?.message ?? result.message });
	}
	/** After someone else has saved it: takes their version, or keeps this one for the next save. */
	settle(which: 'mine' | 'theirs') {
		const stored = this.#shared.savedOf(this.kind, this.handle);
		this.#saved = stored;
		this.isBehind = false;
		if (which === 'theirs') this.change(stored.data);
		else this.#keep();
	}
	/** `seen` is of the review, so nothing goes live that the person has not looked at. */
	async publish(seen: string): Promise<'done' | 'changed' | 'failed'> {
		const { draft } = this.#saved.seen;
		if ((this.dirty || !draft) && !(await this.save())) return 'failed';
		const result = await api('POST', `${this.#path}/publish`, { seen });
		if (result.ok) {
			this.#take(result.data);
			this.data = this.#saved.data;
			this.#keep();
			this.#refresh();
			return 'done';
		}
		if ((result.details as { error?: string } | undefined)?.error === 'impact-changed') {
			return 'changed';
		}
		this.#refuse('Not published', result);
		return 'failed';
	}
	/** Forgets what is not saved. */
	revert() {
		this.change(this.#saved.data);
	}
	/** `what`: the saved draft, or all of it. */
	async remove(what: 'draft' | 'all'): Promise<boolean> {
		const { seen } = this.#saved;
		const path = what === 'draft' ? (`${this.#path}/draft` as const) : this.#path;
		const result = await api('DELETE', path, { seen });
		if (!result.ok) {
			this.#refuse(what === 'draft' ? 'The draft was not discarded' : 'Not deleted', result);
			return false;
		}
		localStorage.removeItem(this.#key);
		if (what === 'draft') {
			this.#take(result.data);
			this.data = this.#saved.data;
		} else this.#shared.library = result.data;
		this.#refresh();
		return true;
	}
	close() {
		if (this.#isClosed) return;
		this.#isClosed = true;
		clearTimeout(this.#timer);
		removeEventListener('pagehide', this.lease.onpagehide);
		this.lease.close();
		// Otherwise the page would go on showing what nobody edits.
		if (this.dirty) {
			void api('DELETE', `${this.#path}/preview`).then(() => this.#refresh());
		}
	}
}

/** Classes, bases and variables of the site, for everyone who styles elements. */
export class SharedStyles {
	readonly #user: string;
	readonly #refresh: () => void;
	/** Undefined: not known, or the person does not see it. */
	library = $state.raw<StyleLibrary>();
	/** The class or the base that the panel of styles changes in place of the element. */
	edit = $state.raw<StyleEdit>();
	/** The variable in the dialog. */
	variable = $state.raw<StyleEdit>();
	asked = $state.raw<AskedVariable>();
	/** The list of variables is open. */
	panel = $state(false);
	#latest = 0;
	#isClosed = false;

	constructor(user: string, refresh: () => void) {
		this.#user = user;
		this.#refresh = () => {
			if (!this.#isClosed) refresh();
		};
	}
	#learned = $state.raw<Record<string, AssetRow>>({});
	/** Files of fonts by id, also those that are only chosen. */
	readonly files = $derived.by(() => ({ ...this.#learned, ...this.library?.files }));
	learnFiles = (rows: readonly AssetRow[]) => {
		this.#learned = { ...this.#learned, ...Object.fromEntries(rows.map((row) => [row.id, row])) };
	};
	load = async () => {
		const result = await api('GET', 'styles');
		if (result.ok) this.library = result.data;
	};

	#dataOf(kind: StyleKind, handle: string): EntryData | undefined {
		const edit = [this.edit, this.variable].find(
			(one) => one?.kind === kind && one.handle === handle,
		);
		return edit?.data;
	}
	readonly classes = $derived.by(
		() =>
			new Map(
				(this.library?.classes ?? []).map((one) => {
					const data = this.#dataOf('classes', one.handle);
					const now = data as { title: string; styles?: PartStyles } | undefined;
					return [one.handle, now ? { ...one, ...now, styles: now.styles ?? {} } : one];
				}),
			),
	);
	baseOf = (component: string): ElementStyles =>
		((this.#dataOf('components', component) ?? this.library?.bases[component])?.styles ??
			{}) as ElementStyles;
	readonly variables = $derived.by(
		() =>
			new Map(
				(this.library?.variables ?? []).map((one): [string, VariableView] => {
					const data = this.#dataOf('variables', one.handle);
					if (!data) return [one.handle, one];
					const title = String(data.title ?? one.title);
					if (data.font) {
						const font = data.font as FontValue;
						const value = valueOfFont(one.handle, font);
						return [one.handle, { ...one, title, value, dark: undefined, font }];
					}
					const { value, dark, font } =
						data.value === undefined && one.developer
							? one.developer
							: (data as unknown as VariableView);
					return [one.handle, { ...one, title, value, dark, font }];
				}),
			),
	);
	/** The variable that is the whole value. */
	variableOf = (value: unknown): VariableView | undefined => {
		const handle = variableIn(value);
		return handle === undefined ? undefined : this.variables.get(handle);
	};

	/** What the files have, as the form of it starts. */
	savedOf(kind: StyleKind, handle: string): Unsaved {
		const { classes = [], bases = {}, variables = [] } = this.library ?? {};
		if (kind === 'components') {
			const base = bases[handle];
			return { data: { styles: base?.styles ?? {} }, seen: base?.seen ?? {} };
		}
		if (kind === 'classes') {
			const found = classes.find((one) => one.handle === handle);
			const { title = handle, styles = {}, seen = {} } = found ?? {};
			return { data: { title, styles }, seen };
		}
		const found = variables.find((one) => one.handle === handle);
		if (!found) return { data: {}, seen: {} };
		const { title, group, value, dark, font, seen, developer, isChanged } = found;
		const values = font ? { font } : { value, ...(dark !== undefined && { dark }) };
		return {
			data: developer ? (isChanged ? values : {}) : { title, group, ...values },
			seen,
		};
	}

	/** Undefined when it cannot be opened now. */
	async start(kind: StyleKind, handle: string): Promise<StyleEdit | undefined> {
		const request = ++this.#latest;
		const [lease] = await Promise.all([
			api('POST', `styles/${kind}/${handle}/lease`, { action: 'hold' }),
			this.load(),
		]);
		if (request !== this.#latest || this.#isClosed) return undefined;
		if (!lease.ok) {
			toast.error('The style was not opened', { description: lease.message });
			return undefined;
		}
		const key = `snaga-style:${this.#user}:${kind}/${handle}`;
		return new StyleEdit(this, key, this.#refresh, kind, handle, lease.data);
	}
	/** The panel goes on with a class or a base. Without a kind, with the element itself. */
	async scope(kind?: 'classes' | 'components', handle?: string): Promise<StyleEdit | undefined> {
		if (this.edit && this.edit.kind === kind && this.edit.handle === handle) return this.edit;
		this.leaveScope();
		if (!kind || handle === undefined) return undefined;
		const edit = await this.start(kind, handle);
		if (edit) this.edit = edit;
		return edit;
	}
	leaveScope = () => {
		// An opening that is on its way ends too.
		this.#latest++;
		this.edit?.close();
		this.edit = undefined;
	};
	leaveVariable = () => {
		this.variable?.close();
		this.variable = undefined;
		this.asked = undefined;
	};
	async create(kind: 'classes' | 'variables', handle: string, data: EntryData) {
		const result = await api('POST', `styles/${kind}/${handle}`, data);
		if (result.ok) this.library = result.data;
		return result;
	}
	/** A handle that nothing has yet. */
	freeHandle(kind: 'classes' | 'variables', wanted: string): string {
		const taken = new Set((this.library?.[kind] ?? []).map(({ handle }) => handle));
		// Names of files and of CSS start with a letter.
		const base = (/^[a-z]/.test(wanted) ? wanted : `x_${wanted}`).slice(0, 50);
		let handle = base;
		for (let next = 2; taken.has(handle); next++) handle = `${base}_${next}`;
		return handle;
	}
	close = () => {
		this.#isClosed = true;
		this.leaveScope();
		this.leaveVariable();
	};
}
