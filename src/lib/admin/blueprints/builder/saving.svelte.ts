import { toast } from 'svelte-sonner';
import { api, type ApiResult } from '../../api.ts';
import type { BuilderPlace } from './place.svelte.ts';
import { type Problems, SECTION } from './problems.svelte.ts';

/** The way of the draft to the file: review, conflict and errors. */
export class Saving {
	readonly #at: BuilderPlace;
	readonly #problems: Problems;

	constructor(at: BuilderPlace, problems: Problems) {
		this.#at = at;
		this.#problems = problems;
	}

	saving = $state(false);
	failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();
	/** The file changed after it was opened here. */
	conflict = $state(false);
	/** Saved content changes with the blueprint, so the person looks first. */
	reviewing = $state<'first' | 'again'>();
	reset() {
		this.failure = undefined;
		this.conflict = false;
		this.reviewing = undefined;
	}

	/** `reviewed`: of the check that the person saw. */
	readonly save = async (reviewed?: string): Promise<boolean> => {
		if (!this.#at.mayEdit || this.saving || this.conflict) return false;
		if (!this.#at.dirty) return true;
		const wrong = this.#at.layout.cards.find((card) => this.#problems.problemOf(card));
		if (wrong) {
			this.#at.reveal(wrong);
			void this.#at.focusSetting('setting-handle');
			return false;
		}
		this.saving = true;
		this.failure = undefined;
		const levels = this.#at.emitAll();
		const { place } = this.#at;
		const { draft } = levels[0]!;
		const result = await api('PUT', this.#at.path, {
			draft,
			seen: this.#at.file.seen,
			moves: this.#at.moves,
			reviewed,
		});
		this.saving = false;
		if (result.ok) {
			this.#at.accept(result.data, levels, place);
			this.#problems.errors = [];
			toast.success(`${this.#at.thing} saved`);
			return true;
		}
		if (result.status === 409) {
			const { error } = result.details as { error?: string };
			if (error === 'review') this.reviewing = reviewed === undefined ? 'first' : 'again';
			else this.conflict = true;
			return false;
		}
		// New sections have their own names here until they are saved.
		this.#problems.errors = result.errors.map(({ handle, message }) => {
			const path = handle.split('/');
			const last = path.pop()!;
			const isOpen = path.every((one, at) => one === place[at]);
			if (!last.startsWith(SECTION) || !isOpen) return { handle, message };
			const [name = '', ...rest] = last.slice(SECTION.length).split('.');
			const { renamed } = levels[path.length]!;
			const own = [...renamed].find(([, there]) => there === name)?.[0] ?? name;
			return { handle: [...path, [`${SECTION}${own}`, ...rest].join('.')].join('/'), message };
		});
		this.failure = result;
		this.#problems.show(this.#problems.errors);
		return false;
	};
}
