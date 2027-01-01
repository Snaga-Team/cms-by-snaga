import { tick, untrack } from 'svelte';
import { bindingsOf } from '../../bindings.ts';
import { own, SHARED } from '../../composition.ts';
import { statesOf } from '../../conditions.ts';
import { isEmpty } from '../../is-empty.ts';
import { WRITING_MARK, type FromPage, type ToPage } from '../../preview/messages.ts';
import { isRichText, richTextToHtml, textOf, type RichTextImage } from '../../rich-text.ts';
import type { Field } from '../../server/blueprints/blueprint-schema.ts';
import { elementOf } from './elements.ts';
import type { PageForm } from '../templates/template-form.svelte.ts';

export interface TextPlace {
	path: string;
	field: Field;
	value: unknown;
}

interface Of {
	readonly form: PageForm;
	readonly isCanvas: boolean;
	/** The chosen element, or else the chosen field. */
	readonly chosen: string | undefined;
	tell: (message: ToPage) => void;
	find: (selector: string) => HTMLElement | undefined;
}

const wordsOf = (value: unknown) =>
	(isRichText(value) ? textOf(value) : String(value)).replace(/\s+/g, '');

/** Text that is typed in its place on the page. Made while the canvas starts. */
export class PageWriting {
	readonly #of: Of;
	/** `mount`: where the editor of a formatted text stands on the page. */
	place = $state.raw<TextPlace & { mount?: HTMLElement; isNew?: boolean }>();

	constructor(of: Of) {
		this.#of = of;
		// The text leaves the page when the typing starts, so the editor has to be there by then.
		$effect(() => {
			if (of.isCanvas) import('../content/RichTextEditor.svelte').catch(() => {});
		});
		$effect(() => {
			const path = of.chosen;
			untrack(() => {
				if (this.place && !(path && `${this.place.path}.`.startsWith(`${path}.`))) {
					void this.close();
				}
			});
		});
	}

	/** The text that the person has clicked, when it can be edited in its place. */
	#textAt(path: string, clicked: string): TextPlace | undefined {
		const { form } = this.#of;
		if (!form.mayEdit || !form.ready) return undefined;
		const element = elementOf(form, path);
		if (!element) {
			const field = form.fieldAt(path);
			// A formatted text of the entry is edited by several people at once, which needs its field.
			if (field?.handle !== path || (field.type !== 'text' && field.type !== 'textarea')) {
				return undefined;
			}
			if (form.isLocked(field) || form.states.get(path)?.readonly) return undefined;
			return { path, field, value: form.shown[path] };
		}
		// The texts of a shared section are edited where it is defined.
		if (element.isInherited || element.node.component === SHARED) return undefined;
		const { props = {} } = element.node;
		const fields = element.info?.fields ?? [];
		const states = statesOf({ fields }, props);
		const bound = bindingsOf(element.node);
		const texts = fields
			.filter(({ type, handle }) => {
				const state = states.get(handle);
				return (
					['text', 'textarea', 'rich_text'].includes(type) &&
					!state?.hidden &&
					!state?.readonly &&
					// Its text belongs to another place.
					!Object.hasOwn(bound, handle) &&
					!form.isOriginOnly(`${element.path}.${handle}`) &&
					!isEmpty(props[handle])
				);
			})
			.map((field): TextPlace => ({
				path: `${element.path}.${field.handle}`,
				field,
				value: props[field.handle],
			}));
		const words = wordsOf(clicked);
		return (
			texts.find(({ value }) => wordsOf(value) === words) ??
			texts.find(({ value }) => wordsOf(value).includes(words))
		);
	}
	/** The text comes from another place, so the way to it is shown instead. */
	#boundAt(path: string): string | undefined {
		const element = elementOf(this.#of.form, path);
		if (!element) return undefined;
		const bound = bindingsOf(element.node);
		const isText = ({ type }: Field) => ['text', 'textarea', 'rich_text'].includes(type);
		const field = element.info?.fields.find((one) => isText(one) && own(bound, one.handle));
		return field && `${element.path}.${field.handle}`;
	}
	open(path: string, clicked: string) {
		const { form } = this.#of;
		const found = this.#textAt(path, clicked);
		if (!found) return void form.focusField(this.#boundAt(path) ?? path);
		form.focus(path);
		this.#start(found);
	}
	/** The text of a new element. Nothing happens while the page does not show it yet. */
	begin(path: string) {
		const found = this.#textAt(path, '');
		if (found) this.#start({ ...found, isNew: true });
	}
	/** The page leaves out a file that is gone. Of the others only the tag matters here. */
	#picture = ({ asset }: RichTextImage) =>
		this.#of.form.files[asset] && { src: '', srcset: '', alt: '', width: 0, height: 0 };
	#start(place: TextPlace & { isNew?: boolean }) {
		const { path, field, value } = place;
		this.place = place;
		this.#of.tell({
			type: 'write',
			path,
			text: isRichText(value) ? textOf(value) : String(value),
			isLong: field.type !== 'text',
			...(field.type === 'rich_text' && {
				tags: [
					...new DOMParser().parseFromString(
						richTextToHtml(value, this.#picture, { showStubs: true }),
						'text/html',
					).body.children,
				].map(({ tagName }) => tagName.toLowerCase()),
			}),
		});
	}
	close = async () => {
		if (!this.place) return;
		this.place = undefined;
		this.#of.form.focus(undefined);
		// The editor of a formatted text has to leave the page first.
		await tick();
		this.#of.tell({ type: 'stop' });
	};
	/** What the page says about the typing. */
	onevent(message: FromPage) {
		const { form } = this.#of;
		if (message.type === 'writing' && this.place) {
			if (!message.ok) {
				const { path, isNew } = this.place;
				this.place = undefined;
				if (!isNew) void form.focusField(path);
				return;
			}
			if (this.place.isNew) form.focus(this.place.path);
			if (this.place.field.type === 'rich_text') {
				const mount = this.#of.find(`[${WRITING_MARK}]`);
				if (mount) this.place = { ...this.place, mount };
			}
		} else if (message.type === 'typed' && this.place) form.set(this.place.path, message.text);
		else if (message.type === 'written') void this.close();
	}
}
