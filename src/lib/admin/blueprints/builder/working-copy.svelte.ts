import { isNested, labelOf, type BlueprintDraft, type RawField } from '../../../blueprint-draft.ts';
import type { BlueprintView } from '../../../server/blueprints/blueprint-types.ts';
import type { Move } from '../../../server/blueprints/schema-changes.ts';
import {
	depthProblem,
	emit,
	fieldsetIn,
	load,
	movesOf,
	patchField,
	putInside,
	sameDraft,
	type Card,
	type Layout,
} from '../blueprint-edit.ts';
import { usesOf } from '../blueprint-place.ts';

/** An open group or repeater: what to come back to. */
interface Step {
	/** Of its card in `layout`. */
	key: string;
	layout: Layout;
	tab: string;
}

/** The blueprint as it is edited: the open level, those around it, and what the file says about it. */
export class WorkingCopy {
	readonly path: `blueprints/${string}/${string}`;
	/** The blueprint as the server gave it. */
	file = $state.raw<BlueprintView>()!;
	/** Groups and repeaters from the blueprint to the open one. */
	trail = $state.raw<Step[]>([]);
	/** Fields of the open place. */
	layout = $state.raw<Layout>()!;
	/** What the file has. */
	protected saved = $state.raw<BlueprintDraft>()!;

	constructor(view: BlueprintView) {
		this.path = `blueprints/${view.area}/${view.owner}`;
		this.take(view);
	}
	/** Starts from the blueprint as the server gave it. */
	protected take(view: BlueprintView) {
		this.file = view;
		this.trail = [];
		this.layout = load(view.draft);
		this.saved = emit(this.layout).draft;
	}

	readonly isFieldset = $derived(this.file.area === 'fieldsets');
	readonly thing = $derived(this.isFieldset ? 'Fieldset' : 'Blueprint');
	/** Handles of the open groups. */
	readonly place = $derived(
		this.trail.map(
			({ key, layout }) => layout.cards.find((card) => card.key === key)!.field.handle,
		),
	);
	/** Names of nested fields in errors start with it. */
	readonly prefix = $derived(this.place.map((handle) => `${handle}/`).join(''));
	/** Handles of the open groups in the file. Undefined when it has no values for this place. */
	readonly origin = $derived.by((): string[] | undefined => {
		const steps = this.trail.map(({ key, layout }) =>
			layout.cards.find((card) => card.key === key)!,
		);
		const isNew = steps.some(
			({ saved, leavesValues, field }) =>
				saved === undefined || (leavesValues && saved !== field.handle),
		);
		return isNew ? undefined : steps.map(({ saved }) => saved!);
	});
	/** The group or the repeater that is open. */
	readonly parent = $derived.by(() => {
		const step = this.trail.at(-1);
		return step?.layout.cards.find(({ key }) => key === step.key)?.field;
	});
	/** Levels above the open fields. A fieldset takes one where it is used. */
	readonly depth = $derived(this.trail.length + (this.isFieldset ? 1 : 0));
	/** What the file says about the open place. */
	readonly view = $derived.by(() => {
		const { file } = this;
		const isNested = this.trail.length > 0;
		const start = this.origin?.map((handle) => `${handle}/`).join('');
		/** The name in this place, or undefined for a field of another one. */
		const here = (path: string) => {
			if (start === undefined || !path.startsWith(start)) return undefined;
			const name = path.slice(start.length);
			return name.includes('/') ? undefined : name;
		};
		return {
			...file,
			/** Of a group, a repeater or a fieldset: some settings work only in the entry itself. */
			isInside: isNested || this.isFieldset,
			system: isNested ? [] : file.system,
			reserved: isNested ? file.reservedInside : file.reserved,
			unused: file.unused.flatMap((one) => {
				const path = here(one.path);
				return path === undefined ? [] : [{ ...one, path }];
			}),
			used: new Map(
				Object.entries(file.used).flatMap(([path, uses]) => {
					const handle = here(path);
					return handle === undefined ? [] : [[handle, uses] as const];
				}),
			),
			unknown: file.unknown.flatMap((one) => {
				const handle = here(one.handle);
				return handle === undefined ? [] : [{ ...one, handle }];
			}),
		};
	});
	/** From the open place out to the blueprint. The first level is the blueprint. */
	emitAll(layout = this.layout) {
		const emitted = emit(layout);
		const levels = [emitted];
		for (const { key, layout } of this.trail.toReversed()) {
			const field = layout.cards.find((card) => card.key === key)!.field;
			const inside = putInside(field, levels[0]!.draft);
			levels.unshift(emit(patchField(layout, key, inside)));
		}
		return levels;
	}
	readonly draft = $derived.by(() => this.emitAll()[0]!.draft);
	/** Fields with another handle than in the file, and what happens to their values. */
	readonly moves = $derived.by((): Move[] =>
		movesOf([
			...this.trail.map(({ layout, key }) => ({ layout, open: key })),
			{ layout: this.layout },
		]),
	);
	/** Of the blueprint, also while a group is open. */
	readonly title = $derived((this.trail[0]?.layout ?? this.layout).title);
	setTitle = (title: string) => (this.layout = { ...this.layout, title });
	/** Fields that the file has at the place, also those of a fieldset. `place`: handles of the file. */
	savedAt(place: readonly string[] | undefined): RawField[] {
		if (!place) return [];
		let { fields } = this.saved;
		for (const handle of place) {
			const field = fields.find((one) => one.handle === handle);
			fields =
				(field?.fieldset === undefined ? field : fieldsetIn(this.file.fieldsets, field.fieldset))
					?.fields ?? [];
		}
		return fields;
	}
	/** `Billing / City` for `billing/city.label`. */
	nameOf(error: string): string {
		let { fields } = this.draft;
		const names: string[] = [];
		for (const part of error.split('.')[0]!.split('/')) {
			const field = fields.find(({ handle }) => handle === part);
			if (!field) break;
			names.push(labelOf(field));
			fields = field.fields ?? [];
		}
		return names.join(' / ');
	}
	readonly dirty = $derived(this.moves.length > 0 || !sameDraft(this.draft, this.saved));
	readonly mayEdit = $derived(this.file.mayManage);
	readonly isFlat = $derived(this.layout.tabs.length === 0);
	isSystem = ({ saved }: Card) => saved !== undefined && this.view.system.includes(saved);
	/** How many entries, terms or locales have a value in it. */
	usesOf = ({ saved }: Card) => (saved === undefined ? 0 : (this.view.used.get(saved) ?? 0));
	/** `34 entries`. */
	amount = (uses: number) =>
		this.file.area === 'fieldsets'
			? `${uses} saved ${uses === 1 ? 'item' : 'items'}`
			: usesOf(this.file.area, this.file.owner, uses);
	/** Why something with so many levels of its own does not fit here. */
	depthProblem = (levels: number) => depthProblem(this.depth, levels);
	fieldsetNamed = (handle: string) => fieldsetIn(this.file.fieldsets, handle);
	fieldsetOf = ({ field }: Card) =>
		field.fieldset === undefined ? undefined : this.fieldsetNamed(field.fieldset);
	/** Where the values of the file are in the working copy. */
	protected nowAt = (path: readonly string[]) =>
		path.map((handle, index) => {
			const from = path.slice(0, index + 1).join('/');
			return this.moves.find((move) => move.from === from)?.to ?? handle;
		});
	/** Values without a field, also in the working copy. */
	readonly unused = $derived.by(() =>
		this.file.unused.filter(({ path }) => {
			const parts = path.split('/');
			let { fields } = this.draft;
			for (const handle of this.nowAt(parts.slice(0, -1))) {
				const field = fields.find((one) => one.handle === handle);
				if (!field) return false;
				fields =
					(field.fieldset === undefined ? field : this.fieldsetNamed(field.fieldset))?.fields ?? [];
			}
			return !fields.some(({ handle }) => handle === parts.at(-1));
		}),
	);
}
