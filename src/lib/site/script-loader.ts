import type { ScriptPlace, SiteScript } from '../scripts.ts';
import { isAllowed } from './consent.ts';

/** Puts scripts on the page, one after another as a browser would. */
export class ScriptLoader {
	#wanted: SiteScript[] = [];
	readonly #started = new Set<string>();
	#queue: Promise<void> = Promise.resolve();
	/** The end of what stands at the start of the body. */
	#top: ChildNode | undefined;

	get hasRun(): boolean {
		return this.#started.size > 0;
	}
	show(items: SiteScript[]): void {
		this.#wanted = items;
		this.update();
	}
	/** Also after a change of consent. */
	update = (): void => {
		const allowed = this.#wanted.filter(({ consent }) => isAllowed(consent));
		const keys = new Set(allowed.map(({ key }) => key));
		// A script that has run cannot be stopped, so the page starts anew without it.
		if ([...this.#started].some((key) => !keys.has(key))) return location.reload();
		for (const item of allowed) {
			if (this.#started.has(item.key)) continue;
			this.#started.add(item.key);
			this.#queue = this.#queue.then(() => this.#run(item)).catch(console.error);
		}
	};

	async #run({ place, code }: SiteScript): Promise<void> {
		const template = document.createElement('template');
		template.innerHTML = code;
		const { content } = template;
		// Its contents would come to life here.
		for (const element of content.querySelectorAll('noscript')) element.remove();
		const scripts = [...content.querySelectorAll('script')];
		this.#insert(place, content);
		// The browser runs only scripts that are created, not those of `innerHTML`.
		for (const inert of scripts) {
			const script = document.createElement('script');
			for (const { name, value } of inert.attributes) script.setAttribute(name, value);
			script.textContent = inert.textContent;
			const isWaited =
				inert.hasAttribute('src') &&
				inert.type !== 'module' &&
				!inert.hasAttribute('async') &&
				!inert.hasAttribute('defer');
			if (!inert.hasAttribute('async')) script.async = false;
			const settled = new Promise<void>((resolve) => {
				script.onload = script.onerror = () => resolve();
			});
			inert.replaceWith(script);
			if (isWaited) await settled;
		}
	}
	#insert(place: ScriptPlace, content: DocumentFragment) {
		if (place === 'head') document.head.append(content);
		else if (place === 'body_end') document.body.append(content);
		else {
			// A script in it is replaced later, so the end is a node of its own.
			const end = document.createComment('');
			content.append(end);
			if (this.#top) this.#top.after(content);
			else document.body.prepend(content);
			this.#top = end;
		}
	}
}
