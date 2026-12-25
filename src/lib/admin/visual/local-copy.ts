import type { Values } from '../../merge.ts';

/** Edits that the server does not have yet, kept in this browser. */
export interface LocalCopy {
	time: number;
	/** The edited fields before the edits. */
	base: Values;
	mine: Values;
}

const read = (key: string): LocalCopy | undefined => {
	try {
		const copy = JSON.parse(localStorage.getItem(key) ?? 'null') as LocalCopy | null;
		return copy?.base && copy.mine ? copy : undefined;
	} catch {
		return undefined;
	}
};

/** One open form: what it keeps, and what forms that were closed have left. */
export class LocalCopies {
	readonly #prefix: string;
	readonly #key: string;
	#leave: (() => void) | undefined;

	/** `place`: the person, the entry and the locale. */
	constructor(place: string, client: string) {
		this.#prefix = `snaga:unsent:${place}:`;
		this.#key = this.#prefix + client;
		// Other tabs see by the lock that this form is still open. A browser without locks, on an
		// address without HTTPS, takes its copy too, which is only a copy.
		void navigator.locks?.request(this.#key, () => {
			return new Promise<void>((resolve) => (this.#leave = resolve));
		});
	}
	/** False when the browser has no place for it. */
	write(copy: LocalCopy | undefined): boolean {
		try {
			if (copy) localStorage.setItem(this.#key, JSON.stringify(copy));
			else localStorage.removeItem(this.#key);
			return true;
		} catch {
			return false;
		}
	}
	/** Takes over what closed forms have left, the latest edit of each field. */
	async takeLeft(): Promise<LocalCopy | undefined> {
		const { held = [] } = (await navigator.locks?.query()) ?? {};
		const open = new Set([this.#key, ...held.map(({ name }) => name)]);
		const keys = Object.keys(localStorage).filter(
			(key) => key.startsWith(this.#prefix) && !open.has(key),
		);
		const copies = keys.flatMap((key) => read(key) ?? []).sort((a, b) => a.time - b.time);
		if (copies.length === 0) return undefined;
		const all = {
			time: copies.at(-1)!.time,
			base: Object.assign({}, ...copies.map(({ base }) => base)) as Values,
			mine: Object.assign({}, ...copies.map(({ mine }) => mine)) as Values,
		};
		if (this.write(all)) for (const key of keys) localStorage.removeItem(key);
		return all;
	}
	close() {
		this.#leave?.();
	}
}
