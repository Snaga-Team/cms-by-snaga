import type { CompositionNode } from '../../composition.ts';
import type { Demo } from '../../demo.ts';
import type { ComponentView, DemoPreview } from '../../server/visual/demo-types.ts';
import { api } from '../api.ts';
import { DraftForm } from '../content/draft-form.svelte.ts';
import type { PreviewTarget } from './SitePreview.svelte';

/** Values that a person tries a component with. They go only to the page that shows them. */
export class DemoForm extends DraftForm {
	slots = $state.raw<Record<string, CompositionNode[]>>({});
	target = $state.raw<PreviewTarget>();
	/** Why the page does not show the values. */
	problem = $state<string>();
	/** Changes when all values are replaced, so the controls are made anew. */
	version = $state(0);
	readonly #handle: string;
	/** Two open tabs do not show the values of each other. */
	readonly #tab = Math.random().toString(36).slice(2, 14);
	#latest = 0;

	constructor(view: ComponentView, { props, slots }: Demo) {
		const { handle, components, locale, choices } = view;
		super(
			{
				...view,
				fields: components[handle]!.fields,
				originLocale: locale,
				choices,
				may: { edit: true },
				state: undefined,
				live: undefined,
				draft: props,
				seen: {},
				liveAddress: undefined,
				files: [],
				terms: [],
				entries: [],
				people: [],
				origin: undefined,
				outdated: {},
				copied: [],
			},
			'',
		);
		this.slots = slots;
		this.#handle = handle;
	}

	get demo(): Demo {
		return { props: $state.snapshot(this.values), slots: this.slots };
	}
	use({ props, slots }: Demo) {
		this.values = props;
		this.slots = slots;
		this.version++;
	}
	/** The page asks the server again, also when nothing has changed. */
	async preview(demo = this.demo) {
		const request = ++this.#latest;
		const result = await api('POST', `components/${this.#handle}/preview`, {
			tab: this.#tab,
			...demo,
		});
		if (request !== this.#latest) return;
		if (result.ok) {
			const { href, ...names }: DemoPreview = result.data;
			this.learn(names);
			this.errors = [];
			this.problem = undefined;
			this.target = { href };
			return;
		}
		this.errors = result.errors.filter(({ handle }) => handle !== '');
		// The control of a field says it by itself.
		const other = result.errors.find(({ handle }) => handle === '');
		this.problem = other?.message ?? (this.errors.length > 0 ? undefined : result.message);
		// A page that is already there stays with the last values that were right.
		if (typeof this.target === 'object') return;
		this.target = result.errors.length > 0 ? 'refused' : 'unavailable';
	}
}
