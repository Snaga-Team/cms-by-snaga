import type { RichTextNode } from '../../../rich-text.ts';
import type { ContentPart } from './content.ts';

const names: Record<string, string> = {
	paragraph: 'p',
	heading: 'h',
	bulletList: 'ul',
	blockquote: 'quote',
	codeBlock: 'code',
};
const wordsOf = (node: RichTextNode): string =>
	node.text ?? (node.content ?? []).map(wordsOf).join('');

/** For tests: a text as one line, such as `h:Title | p:Words`. */
export const richTextToPlain = (part: ContentPart): string =>
	'stub' in part
		? `stub:${part.stub.name}:${part.stub.source}`
		: part.text.content
				.map((node) =>
					node.type === 'image'
						? `img:${String(node.attrs?.caption ?? '')}`
						: `${names[node.type] ?? node.type}:${wordsOf(node)}`,
				)
				.join(' | ');
