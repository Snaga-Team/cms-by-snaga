import type { FieldError } from '../../api.ts';
import { handleProblem, loopProblem, tabOf, unique, type Card } from '../blueprint-edit.ts';
import type { BuilderPlace } from './place.svelte.ts';

const checks = new Set([
	'required',
	'min',
	'max',
	'min_length',
	'max_length',
	'pattern',
	'format',
	'unique',
	'error',
	'integer',
	'precision',
]);
/** Names of sections in errors start with it. */
export const SECTION = 'section:';
export const isPart = (handle: string, start: string) =>
	handle.startsWith(`${start}.`) || handle.startsWith(`${start}/`);

/** What is wrong with the draft: errors of the server and what is seen without it. */
export class Problems {
	readonly #at: BuilderPlace;

	constructor(at: BuilderPlace) {
		this.#at = at;
	}

	errors = $state.raw<FieldError[]>([]);
	/** Errors of the open place and of what is inside it. */
	readonly #here = $derived(
		this.errors
			.filter(({ handle }) => handle.startsWith(this.#at.prefix))
			.map((error) => ({ ...error, handle: error.handle.slice(this.#at.prefix.length) })),
	);
	/** The messages were about the earlier values. */
	readonly forget = (...settings: string[]) => {
		const changed = settings.map((one) => `${this.#at.prefix}${one}`);
		this.errors = this.errors.filter(
			({ handle }) => !changed.some((one) => handle === one || handle.startsWith(`${one}.`)),
		);
	};
	readonly loop = $derived.by(() => loopProblem(this.#at.layout, this.#at.view.system));
	problemOf = (card: Card) => handleProblem(this.#at.layout, card, this.#at.view);
	errorOf = (handle: string, setting: string) =>
		this.#here.find((error) => error.handle === `${handle}.${setting}`)?.message ??
		// Such as an option without a label.
		this.#here.find((error) => error.handle.startsWith(`${handle}.${setting}.`))?.message;
	/** For a mark on the card. */
	hasError = (card: Card) =>
		this.#here.some(({ handle }) => isPart(handle, card.field.handle)) ||
		this.problemOf(card) !== undefined ||
		(this.loop?.handles.includes(card.field.handle) ?? false);
	readonly #sectionErrors = $derived(this.#here.filter(({ handle }) => handle.startsWith(SECTION)));
	sectionError = (handle: string) =>
		this.#sectionErrors.find((error) => error.handle.startsWith(`${SECTION}${handle}.`))?.message;
	/** Opens the place of the first one. */
	show(found: FieldError[]) {
		const first = found[0];
		if (!first) return;
		const path = first.handle.split('/');
		const last = path.pop()!;
		if (last.startsWith(SECTION)) {
			const handle = last.slice(SECTION.length).split('.')[0]!;
			if (!this.#at.open(path)) return;
			this.#at.tab = tabOf(this.#at.layout, handle)?.handle ?? this.#at.tab;
			this.#at.selected = { kind: 'section', handle };
			return;
		}
		const [handle = '', setting = ''] = last.split('.');
		const card = this.#at.find([...path, handle]);
		if (!card) return;
		if (setting === 'conditions') this.#at.panel = 'conditions';
		else if (
			checks.has(setting) &&
			!(card.field.type === 'repeater' && /^m(in|ax)$/.test(setting))
		) {
			this.#at.panel = 'validation';
		}
		void this.#at.focusSetting(`setting-${setting}`);
	}
}
