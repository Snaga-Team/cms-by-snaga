import { WRITING_MARK } from './messages.ts';

interface Options {
	place: HTMLElement;
	/** Line breaks are allowed. */
	isLong: boolean;
	/** The editor puts a formatted text into the place itself. */
	isRich: boolean;
	ontype: (text: string) => void;
	onend: () => void;
}

/** Returns what shows it again. The site may change its other styles meanwhile. */
function hide({ style }: HTMLElement): () => void {
	const [value, priority] = [
		style.getPropertyValue('display'),
		style.getPropertyPriority('display'),
	];
	style.setProperty('display', 'none', 'important');
	return () => style.setProperty('display', value, priority);
}

/**
 * Typing right on the page. What the site has rendered waits aside, still connected to the site, so
 * a refresh during the typing changes it there and not under the cursor.
 *
 * A formatted text comes from `{@html}`, which can write into the element itself. Its editor would
 * take that for typing, so it stands in a copy of the element, and the element waits hidden.
 */
export class Writing {
	/** Where the person types. */
	readonly place: HTMLElement;
	readonly isRich: boolean;
	readonly #options: Options;
	readonly #rendered = document.createDocumentFragment();
	readonly #attributes: [string, string][];
	readonly #ending = new AbortController();
	#showAgain: (() => void) | undefined;
	#changed = false;

	constructor(options: Options) {
		const { place, isRich } = options;
		this.place = isRich ? (place.cloneNode(false) as HTMLElement) : place;
		this.isRich = isRich;
		this.#options = options;
		this.#attributes = [...place.attributes].map(({ name, value }) => [name, value]);
		if (isRich) {
			this.place.setAttribute(WRITING_MARK, '');
			this.#showAgain = hide(place);
			// Before it, so that it is the first one between the marks of the element.
			place.before(this.place);
			return;
		}
		const text = place.textContent ?? '';
		this.#rendered.append(...place.childNodes);
		place.textContent = text;
		place.setAttribute('contenteditable', 'plaintext-only');
		// Otherwise a browser types special spaces instead of the usual ones.
		place.style.whiteSpace = 'pre-wrap';
		const { signal } = this.#ending;
		place.addEventListener('input', () => options.ontype(this.#read()), { signal });
		place.addEventListener('blur', () => options.onend(), { signal });
		place.addEventListener(
			'keydown',
			(event) => {
				if (event.key !== 'Enter' || options.isLong || event.isComposing) return;
				event.preventDefault();
				options.onend();
			},
			{ signal },
		);
		place.focus({ preventScroll: true });
		getSelection()?.selectAllChildren(place);
	}
	#read(): string {
		this.#changed = true;
		// A browser ends the last line with a break of its own.
		const text = (this.place.textContent ?? '').replace(/\n$/, '');
		return this.#options.isLong ? text : text.replace(/\s*\n\s*/g, ' ');
	}
	/** Ends the typing. What was typed stays on the page until `restore`. */
	stop() {
		this.#ending.abort();
		if (this.#changed) this.#reset();
		else this.restore();
	}
	#reset() {
		for (const { name } of [...this.place.attributes]) this.place.removeAttribute(name);
		for (const [name, value] of this.#attributes) this.place.setAttribute(name, value);
	}
	/** Gives the place back to the site, with everything that has come meanwhile. */
	restore() {
		if (this.#showAgain) {
			this.place.remove();
			this.#showAgain();
			this.#showAgain = undefined;
			return;
		}
		if (!this.#rendered.hasChildNodes()) return;
		this.#reset();
		this.place.replaceChildren(this.#rendered);
	}
}
