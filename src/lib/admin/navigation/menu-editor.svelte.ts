import { tick, untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import {
	fieldOf,
	fieldsOf,
	heightOf,
	ITEMS,
	partsOf,
	placed,
	treeField,
	UNTITLED,
	withItem,
	withLink,
	withoutItem,
	type MenuItem,
	type PlacedItem,
} from '../../menu.ts';
import type { Values } from '../../merge.ts';
import type { MenuTarget } from '../../server/navigation/menus-types.ts';
import type { MenuView, TargetChoices } from '../../server/navigation/menus-types.ts';
import { api, type FieldError } from '../api.ts';
import { DraftForm } from '../content/draft-form.svelte.ts';
import { TreeDrag } from '../tree-drag.svelte.ts';
import { branchOf, openRows, type Target } from '../tree-drag.ts';

/** Closed branches, as `<menu>/<item>`. */
export const collapsed = new SvelteSet<string>();

interface MenuRowItem extends PlacedItem {
	title: string;
	link: string;
	/** Why the site leaves the item out. */
	problem: string;
}
interface EditedItem {
	item: MenuItem;
	isNew: boolean;
	parent?: string | undefined;
	/** Level of the item, from 0. */
	depth: number;
	/** Handle of the field that gets the focus. */
	focus: string;
	/** Values to put back after Cancel. */
	before: Values;
	kept: Values;
	errors: FieldError[];
}

const treeOf = (values: Values | undefined) => (values?.[ITEMS] ?? []) as MenuItem[];
const textOf = (values: Values | undefined, id: string) =>
	(values?.[fieldOf(id, 'label')] ?? '') as string;

/** One menu that a person edits, in its own section or next to a page. */
export class MenuEditor {
	readonly handle: string;
	readonly title: string;
	readonly locale: string;
	readonly form: DraftForm;
	/** The order and the links belong to the origin locale. */
	readonly mayArrange: boolean;
	readonly #onclose: () => void;
	/** Marks of the translations change after applying. */
	details = $state.raw<MenuView>()!;
	readonly items = $derived.by(() =>
		treeOf(this.form.isTranslation ? this.form.origin : this.form.values),
	);
	readonly all = $derived.by(() =>
		placed(this.items).map((row): MenuRowItem => ({
			...row,
			title: this.labelOf(row.key),
			...this.describe(row.item),
		})),
	);

	search = $state('');
	readonly wanted = $derived(this.search.trim().toLowerCase());
	readonly found = $derived(
		new Set(
			this.all
				.filter(({ title, link }) => `${title}\n${link}`.toLowerCase().includes(this.wanted))
				.map(({ key }) => key),
		),
	);
	/** While a search hides items, the order cannot change. */
	readonly rows = $derived.by(() =>
		this.wanted
			? this.all.filter(({ key }) => branchOf(this.all, key).some((row) => this.found.has(row.key)))
			: openRows(this.all, (key) => collapsed.has(this.branch(key))),
	);

	checked = $state.raw<string[]>([]);
	/** An item hidden by the search or gone is not selected any more. */
	readonly shownKeys = $derived(
		new Set((this.wanted ? this.rows : this.all).map(({ key }) => key)),
	);
	readonly selected = $derived(this.checked.filter((key) => this.shownKeys.has(key)));

	readonly drag: TreeDrag<MenuRowItem>;
	/** The item in the dialog. */
	editing = $state.raw<EditedItem>();
	/** Items that the person is asked about before they go. */
	removing = $state.raw<string[]>([]);
	confirming = $state(false);
	readonly removed = $derived([
		...new Set(this.removing.flatMap((key) => branchOf(this.all, key).map((row) => row.key))),
	]);

	/**
	 * Targets that have been seen: those of the menu at the start and those chosen or looked up since.
	 * Nothing leaves it, so an undone or former value keeps its name.
	 */
	#found = $state.raw<MenuTarget[]>([]);
	/** Ids that the server has been asked about: without a target they are gone or closed. */
	#answered = $state.raw<ReadonlySet<string>>(new Set());
	#asked = new Set<string>();

	/** `onclose`: after the dialog of an item. */
	constructor(view: MenuView, onclose: () => void = () => {}) {
		this.handle = view.handle;
		this.title = view.title;
		this.locale = view.locale;
		this.details = view;
		this.#onclose = onclose;
		this.form = new DraftForm(view, `navigation/${view.handle}`, {
			fieldsOf: () => [treeField, ...fieldsOf(this.items, view.itemFields, this.labelOf)],
			reveal: this.reveal,
			show: (name, values) => {
				if (name !== ITEMS) return undefined;
				const rows = placed(treeOf(values)).map(
					({ key, place }) =>
						`${'— '.repeat(place.depth)}${textOf(values, key) || this.labelOf(key)}`,
				);
				return rows.join('\n') || 'Empty';
			},
		});
		this.#found = view.targets;
		this.#answered = new Set(this.all.flatMap(({ item }) => item.entry ?? item.term ?? []));
		// A conflict or a former version can bring items that the menu did not have at the start.
		$effect(() => {
			const unknown = this.all.flatMap(({ item }) => {
				const id = item.entry ?? item.term;
				if (!id || this.target(item) || untrack(() => this.#answered.has(id))) return [];
				return this.#asked.has(id) ? [] : [id];
			});
			if (unknown.length > 0) untrack(() => void this.#lookUp(unknown));
		});
		this.mayArrange = this.form.mayEdit && !this.form.isTranslation;
		this.drag = new TreeDrag<MenuRowItem>({
			rows: () => this.rows,
			mayStart: () => this.mayArrange && !this.wanted,
			limitOf: ({ item }) => Math.max(0, this.details.maxDepth - heightOf([item])),
			ondrop: (row, { parent, before }: Target) => {
				this.#setItems(withItem(withoutItem(this.items, row.key), row.item, parent, before));
				if (parent) collapsed.delete(this.branch(parent));
				void tick().then(() => document.getElementById(`move-${row.key}`)?.focus());
			},
		});
	}
	async #lookUp(ids: string[]) {
		for (const id of ids) this.#asked.add(id);
		// An address has a limit of length.
		for (let from = 0; from < ids.length; from += 100) {
			const some = ids.slice(from, from + 100);
			const query = new URLSearchParams([['locale', this.locale], ...some.map((id) => ['id', id])]);
			const result = await api('GET', `navigation/${this.handle}/targets?${query}`);
			// Asked again after the next change.
			if (!result.ok) for (const id of some) this.#asked.delete(id);
			else {
				this.#found = [...this.#found, ...result.data.targets];
				this.#answered = new Set([...this.#answered, ...some]);
			}
		}
	}
	/** What the item leads to, if it is known. */
	target = ({ entry, term }: Pick<MenuItem, 'entry' | 'term'>): MenuTarget | undefined => {
		const id = term ?? entry;
		if (!id) return undefined;
		const isIt = (other: MenuTarget) => other.id === id && (other.kind === 'term') === !!term;
		return this.details.targets.find(isIt) ?? this.#found.find(isIt);
	};
	learn = (target: MenuTarget) => {
		this.#found = [target, ...this.#found.filter(({ id }) => id !== target.id)];
	};
	#setItems(next: MenuItem[]) {
		this.form.values[ITEMS] = next;
	}
	#handlesOf = (id: string) => this.details.itemFields.map((field) => fieldOf(id, field.handle));

	/** Name of the row among the closed ones. */
	branch = (key: string) => `${this.handle}/${key}`;
	toggle = (key: string) => {
		const branch = this.branch(key);
		if (!collapsed.delete(branch)) collapsed.add(branch);
	};
	labelOf = (id: string): string =>
		textOf(this.form.values, id) || textOf(this.form.origin, id) || UNTITLED;
	describe = ({ entry, term, url, collection, limit }: MenuItem) => {
		const { sources } = this.details;
		if (url !== undefined) return { link: url, problem: '' };
		if (collection) {
			const name = sources.find((source) => source.handle === collection)?.title;
			const link = `${name ?? 'A collection you cannot open'} · ${limit} newest by date`;
			return { link, problem: '' };
		}
		if (!entry && !term) return { link: 'No link', problem: '' };
		const target = this.target({ entry, term });
		if (!target && !this.#answered.has((term ?? entry)!)) return { link: 'Loading…', problem: '' };
		if (!target) return { link: 'It is gone, or you cannot open it', problem: 'Not found' };
		const address = target.address ? decodeURI(target.address) : 'No address yet';
		return {
			link: target.kind === 'page' ? address : `${target.group} → ${address}`,
			problem: target.isLive ? '' : 'Not published',
		};
	};
	filledIn = (at: string, id: string) =>
		at === this.locale
			? textOf(this.form.values, id) !== ''
			: !!this.details.texts.find((texts) => texts.locale === at)?.filled.includes(id);
	outdatedIn = (at: string, id: string) =>
		at === this.locale
			? this.details.itemFields.some((field) => this.form.isOutdated(fieldOf(id, field.handle)))
			: !!this.details.texts.find((texts) => texts.locale === at)?.outdated.includes(id);
	async reload() {
		const query = new URLSearchParams({ locale: this.locale });
		const result = await api('GET', `navigation/${this.handle}?${query}`);
		if (result.ok) this.details = result.data;
	}

	// ——— One item ———

	open = (item: MenuItem, depth: number, focus = 'label', isNew = false, parent?: string) => {
		const values = $state.snapshot(this.form.values);
		const names = this.#handlesOf(item.id);
		const { kept, errors } = this.form;
		this.editing = {
			item,
			isNew,
			parent,
			depth,
			focus: fieldOf(item.id, focus),
			before: Object.fromEntries(names.map((name) => [name, values[name]])),
			kept,
			errors,
		};
	};
	add = (parent?: PlacedItem) => {
		const id = crypto.randomUUID().slice(0, 8);
		this.open({ id }, parent ? parent.place.depth + 1 : 0, 'label', true, parent?.key);
	};
	/** Opens the item that a message is about. */
	reveal = (name: string) => {
		untrack(() => {
			const [id, field] = partsOf(name) ?? [];
			if (!id || this.editing?.item.id === id) return;
			const row = this.all.find(({ key }) => key === id);
			if (row) this.open(row.item, row.place.depth, field);
		});
	};
	cancel = () => {
		if (!this.editing) return;
		const { form } = this;
		const { before, kept, errors } = this.editing;
		for (const [name, value] of Object.entries(before)) form.values[name] = value;
		const others = Object.entries(form.kept).filter(([name]) => !(name in before));
		const own = Object.entries(kept).filter(([name]) => name in before);
		form.kept = Object.fromEntries([...others, ...own]);
		form.errors = errors;
		this.editing = undefined;
		this.#onclose();
	};
	put = (item: MenuItem) => {
		if (!this.editing || !this.mayArrange) return;
		const { isNew, parent } = this.editing;
		this.#setItems(isNew ? withItem(this.items, item, parent) : withLink(this.items, item));
		if (parent) collapsed.delete(this.branch(parent));
	};
	submit = (item: MenuItem) => {
		this.put(item);
		this.editing = undefined;
		this.#onclose();
	};

	// ——— Removal ———

	ask = (keys: string[]) => {
		this.removing = keys;
		this.confirming = true;
	};
	remove = () => {
		const gone = this.removed;
		this.#setItems(
			this.removing.reduce((tree: MenuItem[], key) => withoutItem(tree, key), this.items),
		);
		for (const name of gone.flatMap(this.#handlesOf)) this.form.values[name] = undefined;
		this.checked = [];
		document.getElementById('main')?.focus();
	};
}
