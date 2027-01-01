import { placeOf } from '../elements.ts';
import type { FromPage, ToPage } from '../messages.ts';
import { Writing } from '../writing.ts';
import type { Places } from './places.ts';

/** Typing on the page: one text at a time, from `write` of the editor to `written`. */
export class Typing {
	readonly #places: Places;
	readonly #tell: (message: FromPage) => void;
	#writing: Writing | undefined;
	/** What was typed stays on the page until the site shows it itself. */
	#ended: Writing | undefined;
	#settling: ReturnType<typeof setTimeout> | undefined;

	constructor(places: Places, tell: (message: FromPage) => void) {
		this.#places = places;
		this.#tell = tell;
	}

	get isOn() {
		return this.#writing !== undefined;
	}
	has = (node: Node | undefined) => this.#writing?.place.contains(node ?? null) ?? false;

	start({ path, text, isLong, tags }: Extract<ToPage, { type: 'write' }>) {
		this.finish(true);
		this.settle();
		const place = placeOf(this.#places.nodesAt(path), text, tags);
		if (place) {
			this.#writing = new Writing({
				place,
				isLong,
				isRich: tags !== undefined,
				ontype: (text) => this.#tell({ type: 'typed', text }),
				onend: () => this.finish(),
			});
		}
		this.#tell({ type: 'writing', ok: place !== undefined });
	}
	finish(isAsked = false) {
		if (!this.#writing) return;
		// The editor takes its formatted text away first, and asks then.
		if (this.#writing.isRich && !isAsked) return this.#tell({ type: 'written' });
		this.settle();
		this.#writing.stop();
		this.#ended = this.#writing;
		this.#writing = undefined;
		this.#settling = setTimeout(() => this.settle(), 2000);
		this.#tell({ type: 'written' });
	}
	/** The site shows the text now, or it had the time to. */
	settle() {
		clearTimeout(this.#settling);
		this.#ended?.restore();
		this.#ended = undefined;
	}
	stop() {
		clearTimeout(this.#settling);
	}
}
