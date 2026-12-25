import { onDestroy, tick } from 'svelte';
import { toast } from 'svelte-sonner';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import { propertyNames, type StyleProperty } from '../../style-properties.ts';
import {
	BASE,
	classesOf,
	cssOf,
	entriesOf,
	partMark,
	ROOT,
	sourcesOf,
	states,
	stylesOf,
	withValues,
	type Layer,
	type PartStyles,
	type State,
	type StyleEntry,
	type StyleValue,
} from '../../styles.ts';
import type { CanvasView } from '../visual/canvas-view.svelte.ts';
import type { ChosenElement } from '../visual/elements.ts';
import { count } from '../format.ts';
import type { SharedStyles } from './shared-styles.svelte.ts';
import type { Structure, StyleChange } from '../visual/structure.svelte.ts';
import { lookAt, showStyle, type Look } from './style-values.ts';

/** Styles of one part, for another element. */
let copied = $state.raw<PartStyles>();

interface Of {
	readonly view: CanvasView;
	readonly structure: Structure;
	readonly shared: SharedStyles;
	readonly element: ChosenElement;
	readonly files: Record<string, AssetRow>;
	readonly isFixed: boolean;
	/** Names of the languages, when the page has the layout of the origin and a look of its own. */
	readonly languages: { own: string; origin: string } | undefined;
}

/**
 * The styles of one element as the panel sees them: the chosen part and state, where the values
 * come from and how they are changed. Made while the panel starts, one for each element.
 */
export class Design {
	readonly #of!: Of;

	readonly parts = $derived(this.#of.element.info?.styles ?? {});
	wantedPart = $state<string>();
	readonly part = $derived(
		this.wantedPart !== undefined && Object.hasOwn(this.parts, this.wantedPart)
			? this.wantedPart
			: (Object.keys(this.parts)[0] ?? ROOT),
	);
	at = $state<State>('default');
	readonly breakpoint = $derived(this.#of.view.breakpoint.handle);
	readonly width = $derived(this.#of.view.breakpoint.label);
	readonly stateLabel = $derived(states.find(({ handle }) => handle === this.at)!.label);

	// ——— What the page says ———

	readonly hasRoot = $derived(Object.hasOwn(this.parts, ROOT));
	/** Null: the page does not have the part. */
	look = $state.raw<Look | null>();

	// ——— Values and their sources ———

	readonly elementLabel = $derived(this.#of.languages?.own ?? 'This element');
	readonly applied = $derived(classesOf(this.#of.element.node.classes)[this.part] ?? []);
	readonly componentLabel = $derived(this.#of.element.info?.label ?? this.#of.element.label);
	readonly baseTitle = $derived(`${this.componentLabel} base`);
	/** A class or the base, while the panel changes it in place of the element. */
	readonly edit = $derived(
		this.#of.shared.edit?.kind === 'classes'
			? this.applied.includes(this.#of.shared.edit.handle)
				? this.#of.shared.edit
				: undefined
			: this.#of.shared.edit?.handle === this.#of.element.node.component
				? this.#of.shared.edit
				: undefined,
	);
	readonly scope = $derived(
		!this.edit ? 'element' : this.edit.kind === 'components' ? 'base' : this.edit.handle,
	);
	/** `base` can be the name of a class, so classes have a mark. */
	readonly scopes = $derived([
		{ value: 'element', label: this.elementLabel },
		...this.applied.flatMap((handle) => {
			const found = this.#of.shared.classes.get(handle);
			return found ? [{ value: `class:${handle}`, label: `${found.title} (class)` }] : [];
		}),
		{ value: 'base', label: this.baseTitle },
	]);
	readonly scopeTitle = $derived(
		this.edit?.kind === 'classes'
			? (this.#of.shared.classes.get(this.edit.handle)?.title ?? this.edit.handle)
			: this.baseTitle,
	);
	readonly readonly = $derived(this.edit ? !this.edit.mayEdit : this.#of.isFixed);

	readonly styles = $derived(
		stylesOf(
			this.#of.element.follows
				? this.#of.element.follows.own?.styles
				: this.#of.element.node.styles,
		),
	);
	/** Of all parts. */
	readonly ownCount = $derived(entriesOf(this.styles).length);
	/** Up to the one that is changed: what is above it belongs to this element. */
	readonly layers = $derived.by((): Layer[] => {
		const { shared, element, languages } = this.#of;
		const all: (Layer & { scope: string })[] = [
			{
				scope: 'code',
				label: 'Site',
				isCode: true,
				styles: { [BASE]: { default: this.look?.values ?? {} } },
			},
			{
				scope: 'base',
				label: this.baseTitle,
				styles: stylesOf(shared.baseOf(element.node.component))[this.part] ?? {},
			},
			...this.applied.flatMap((handle) => {
				const found = shared.classes.get(handle);
				if (!found) return [];
				const { [this.part]: styles = {} } = stylesOf({ [this.part]: found.styles });
				return [{ scope: `class:${handle}`, label: found.title, styles }];
			}),
			...(languages
				? [
						{
							scope: 'origin',
							label: languages.origin,
							styles: stylesOf(element.follows?.original?.styles)[this.part] ?? {},
						},
					]
				: []),
			{ scope: 'element', label: this.elementLabel, styles: this.styles[this.part] ?? {} },
		];
		const wanted = this.edit?.kind === 'classes' ? `class:${this.scope}` : this.scope;
		return all.slice(0, all.findIndex((one) => one.scope === wanted) + 1);
	});
	readonly own = $derived(this.layers.at(-1)!);
	readonly entries = $derived(entriesOf({ [this.part]: this.own.styles }));
	readonly here = $derived(
		this.entries.filter((entry) => entry.breakpoint === this.breakpoint && entry.state === this.at),
	);
	/** The strongest class: values that move there look the same on this element. */
	readonly lastClass = $derived(
		this.applied.length > 0 ? this.#of.shared.classes.get(this.applied.at(-1)!) : undefined,
	);
	readonly css = $derived(
		cssOf(
			{ [this.part]: this.own.styles },
			{
				name: this.#of.element.node.component.replaceAll('_', '-'),
				write: (_, value) => (typeof value === 'string' ? value : `url("${this.show(value)}")`),
				hasRoot: this.hasRoot,
			},
		).replaceAll(':not(#\\#)', ''),
	);

	constructor(of: Of) {
		this.#of = of;
		$effect(() => {
			// The states of the outer part are for all of them.
			const mark = partMark(of.element.node.id, this.hasRoot ? ROOT : this.part);
			of.view.forced = this.at === 'default' ? undefined : { mark, state: this.at };
			return () => (of.view.forced = undefined);
		});
		$effect(() => {
			void [of.view.shown, of.view.width, this.at];
			const mark = partMark(of.element.node.id, this.part);
			let isOver = false;
			// The window of the page has to take its new width first.
			void tick().then(() => {
				const document = of.view.document();
				if (document && !isOver) this.look = lookAt(document, mark, propertyNames) ?? null;
			});
			return () => (isOver = true);
		});
		$effect(() => {
			// The class is no longer on the element.
			if (of.shared.edit && !this.edit) of.shared.leaveScope();
		});
		onDestroy(() => of.shared.leaveScope());
	}

	sources = (property: StyleProperty) =>
		sourcesOf(this.layers, property, this.breakpoint, this.at).filter(({ value }) => value !== '');
	show = (value: StyleValue) =>
		this.#of.shared.variableOf(value)?.title ??
		showStyle(value, (asset) => this.#of.files[asset]?.name);

	/** In the element, or in the shared style that is open. */
	change(changes: readonly StyleChange[]) {
		if (!this.edit) return this.#of.structure.style(this.#of.element.path, changes);
		let next: Record<string, unknown> = this.edit.partOf(this.part);
		for (const { breakpoint, state, values } of changes) {
			next = withValues(next, [breakpoint, state], values) ?? {};
		}
		this.edit.setPart(this.part, next);
	}
	set = (values: Record<StyleProperty, StyleValue | null>) =>
		this.change([{ part: this.part, breakpoint: this.breakpoint, state: this.at, values }]);
	/** One change for each width and state. */
	withoutValues(list: readonly StyleEntry[]): StyleChange[] {
		const changes = new Map<string, StyleChange>();
		for (const { part, breakpoint, state, property } of list) {
			const key = `${breakpoint} ${state}`;
			const change = changes.get(key) ?? { part, breakpoint, state, values: {} };
			change.values[property] = null;
			changes.set(key, change);
		}
		return [...changes.values()];
	}
	reset = (list: readonly StyleEntry[]) => this.change(this.withoutValues(list));

	// ——— Moving values into a class ———

	/** The class gets the values at once, and the element gives them up when the class is saved. */
	async updateClass(handle: string) {
		const { element, shared, structure } = this.#of;
		const { path } = element;
		// The person can look at another part before the class is open, and before it is saved.
		const { part } = this;
		const moved = this.entries.filter(({ value }) => typeof value === 'string');
		const opened = await shared.scope('classes', handle);
		if (!opened?.mayEdit) return;
		let next: Record<string, unknown> = opened.partOf(part);
		for (const { breakpoint, state, property, value } of moved) {
			next = withValues(next, [breakpoint, state], { [property]: value }) ?? {};
		}
		opened.setPart(part, next);
		opened.onsaved = () => {
			// Only what is still the same: the rest was changed since.
			const still = entriesOf({ [part]: this.styles[part] ?? {} }).filter((entry) =>
				moved.some(
					(one) =>
						one.breakpoint === entry.breakpoint &&
						one.state === entry.state &&
						one.property === entry.property &&
						one.value === entry.value,
				),
			);
			structure.style(path, this.withoutValues(still));
		};
	}

	// ——— Copy and paste ———

	get canPaste() {
		return !!copied;
	}
	copy = () => {
		copied = $state.snapshot(this.own.styles) as PartStyles;
		toast(`${count(this.entries.length, 'value')} copied`, { id: 'styles' });
	};
	paste = () => {
		if (!copied) return;
		const part = this.part;
		this.change(
			entriesOf({ [part]: copied }).reduce<StyleChange[]>((changes, entry) => {
				const { breakpoint, state, property, value } = entry;
				const same = changes.find((one) => one.breakpoint === breakpoint && one.state === state);
				if (same) same.values[property] = value;
				else changes.push({ part, breakpoint, state, values: { [property]: value } });
				return changes;
			}, []),
		);
	};
}
