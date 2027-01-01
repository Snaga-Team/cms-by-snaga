import * as Y from 'yjs';
import type { Field } from './server/blueprints/blueprint-schema.ts';
import {
	isRichText,
	richTextProblem,
	isBlankText,
	type RichText,
	type RichTextNode,
} from './rich-text.ts';

/**
 * Texts that people edit together. The browser and the server keep the same Yjs document for each
 * text, so edits made at the same time are merged. Other values are replaced as a whole.
 */
type Kind = 'plain' | 'rich';
const NAME = 'text';

const plainTypes = new Set<Field['type']>(['text', 'textarea', 'code', 'json']);
const isBlank = (value: unknown) => value === undefined || value === null || value === '';

/** Undefined: the value is not a text, or the file has something else in this field. */
export function textKind({ type }: Pick<Field, 'type'>, value: unknown): Kind | undefined {
	if (plainTypes.has(type))
		return isBlank(value) || typeof value === 'string' ? 'plain' : undefined;
	if (type !== 'rich_text') return undefined;
	return isBlank(value) || !richTextProblem(value) ? 'rich' : undefined;
}

/** Without the settings that nobody chose, so the file stays short. */
export function cleanNode({ type, text, attrs, marks, content }: RichTextNode): RichTextNode {
	const kept = Object.entries(attrs ?? {}).filter(
		([name, setting]) => setting !== null && !(name === 'start' && setting === 1),
	);
	return {
		type,
		...(kept.length > 0 && { attrs: Object.fromEntries(kept) }),
		...(marks && {
			marks: marks.map((mark) => ({
				type: mark.type,
				...(mark.type === 'link' && { attrs: { href: mark.attrs?.href } }),
			})),
		}),
		...(text !== undefined && { text }),
		...(content && { content: content.map(cleanNode) }),
	};
}

/** How much two lists have in common at the start and at the end. */
function common<T>(a: ArrayLike<T>, b: ArrayLike<T>): [start: number, end: number] {
	const most = Math.min(a.length, b.length);
	let start = 0;
	while (start < most && a[start] === b[start]) start++;
	let end = 0;
	while (end < most - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
	return [start, end];
}

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;

/** Changes only the part that differs, so what others type around it stays. */
function writePlain(text: Y.Text, next: string) {
	const now = text.toString();
	if (now === next) return;
	let [start, end] = common(now, next);
	// Half of an emoji is not a character.
	if (start > 0 && isHigh(now.charCodeAt(start - 1))) start--;
	if (end > 0 && isHigh(now.charCodeAt(now.length - end - 1))) end--;
	text.delete(start, now.length - start - end);
	text.insert(start, next.slice(start, next.length - end));
}

/** The same tree that the editor of the browser keeps in the document. */
function toShared(nodes: RichTextNode[]): (Y.XmlElement | Y.XmlText)[] {
	const shared: (Y.XmlElement | Y.XmlText)[] = [];
	let run: { insert: string; attributes: Record<string, unknown> }[] = [];
	const endRun = () => {
		if (run.length === 0) return;
		const text = new Y.XmlText();
		text.applyDelta(run);
		shared.push(text);
		run = [];
	};
	for (const { type, text, attrs, marks, content } of nodes) {
		if (type === 'text') {
			const attributes = (marks ?? []).map((mark) => [mark.type, mark.attrs ?? {}]);
			run.push({ insert: text ?? '', attributes: Object.fromEntries(attributes) });
			continue;
		}
		endRun();
		const element = new Y.XmlElement(type);
		// The types know only strings, but a level of a heading is a number.
		for (const [name, value] of Object.entries(attrs ?? {}))
			element.setAttribute(name, value as string);
		if (content) element.insert(0, toShared(content));
		shared.push(element);
	}
	endRun();
	return shared;
}

interface Run {
	insert: string;
	attributes?: Record<string, object>;
}
function fromShared(parent: Y.XmlFragment | Y.XmlElement): RichTextNode[] {
	return parent.toArray().flatMap((child): RichTextNode[] => {
		if (child instanceof Y.XmlText) {
			return (child.toDelta() as Run[]).map(({ insert, attributes = {} }) => {
				const marks = Object.entries(attributes)
					// The editor adds a hash to the name of a mark that can be there twice.
					.map(([name, attrs]) => ({ type: name.replace(/--.{8}$/, ''), attrs: { ...attrs } }))
					.sort((a, b) => (a.type < b.type ? -1 : 1));
				return { type: 'text', text: insert, ...(marks.length > 0 && { marks }) };
			});
		}
		if (!(child instanceof Y.XmlElement)) return [];
		const content = fromShared(child);
		return [
			{
				type: child.nodeName,
				attrs: child.getAttributes() as Record<string, unknown>,
				...(content.length > 0 && { content }),
			},
		];
	});
}

/** Blocks that did not change stay in place, with what others are typing in them. */
function writeRich(fragment: Y.XmlFragment, next: RichTextNode[]) {
	const texts = (nodes: RichTextNode[]) => nodes.map((node) => JSON.stringify(cleanNode(node)));
	const wanted = new Y.Doc().getXmlFragment(NAME);
	wanted.insert(0, toShared(next));
	const [now, then] = [texts(fromShared(fragment)), texts(fromShared(wanted))];
	const [start, end] = common(now, then);
	fragment.delete(start, now.length - start - end);
	fragment.insert(start, toShared(next.slice(start, then.length - end)));
}

/**
 * For the history of one person. A block that this person made can have text of others by now, and
 * a text cannot be left without blocks.
 */
export function mayUndo({ content }: Y.Item): boolean {
	const type = content instanceof Y.ContentType ? content.type : undefined;
	if (!(type instanceof Y.XmlElement || type instanceof Y.XmlText)) return true;
	if (type.length > 0) return false;
	const { parent } = type;
	return !(parent instanceof Y.XmlFragment && !parent.parent && parent.length === 1);
}

export class SharedText {
	readonly doc = new Y.Doc();
	readonly kind: Kind;
	/** What the text of the file looks like after a way through the document. */
	#known: { value: unknown; shared: string } | undefined;

	constructor(kind: Kind, value?: unknown) {
		this.kind = kind;
		if (value !== undefined) this.write(value);
	}

	get type(): Y.Text | Y.XmlFragment {
		return this.kind === 'plain' ? this.doc.getText(NAME) : this.doc.getXmlFragment(NAME);
	}
	read(): string | RichText | undefined {
		if (this.kind === 'plain') return this.doc.getText(NAME).toString() || undefined;
		const content = fromShared(this.doc.getXmlFragment(NAME)).map(cleanNode);
		const value: RichText = { type: 'doc', content };
		return isBlankText(value) ? undefined : value;
	}
	/** `base` itself while nobody changed it: a file edited by hand may say the same differently. */
	valueOver(base: unknown): unknown {
		const now = this.read();
		if (this.kind === 'plain') return now === (base || undefined) ? base : now;
		if (this.#known?.value !== base || !this.#known) {
			const shared = JSON.stringify(new SharedText('rich', base).read()) ?? '';
			this.#known = { value: base, shared };
		}
		return (JSON.stringify(now) ?? '') === this.#known.shared ? base : now;
	}
	write(value: unknown, origin?: unknown) {
		this.doc.transact(() => {
			if (this.kind === 'plain') {
				writePlain(this.doc.getText(NAME), typeof value === 'string' ? value : '');
			} else {
				writeRich(this.doc.getXmlFragment(NAME), isRichText(value) ? value.content : []);
				this.#keepBlock();
			}
		}, origin);
	}
	/** Two people can each delete the block that the other one has left. The editor needs one. */
	repair(origin: unknown) {
		if (this.kind === 'rich') this.doc.transact(() => this.#keepBlock(), origin);
	}
	#keepBlock() {
		const fragment = this.doc.getXmlFragment(NAME);
		const hadBlocks = fragment._start !== null;
		if (fragment.length === 0 && hadBlocks) fragment.push([new Y.XmlElement('paragraph')]);
	}
}

export function encodeUpdate(update: Uint8Array): string {
	let text = '';
	for (const byte of update) text += String.fromCharCode(byte);
	return btoa(text);
}
export const decodeUpdate = (text: string) =>
	Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
