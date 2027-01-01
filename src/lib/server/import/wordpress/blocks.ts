/** A block of the WordPress editor. Text outside of blocks has no name. */
export interface WpBlock {
	/** With its namespace, such as `core/paragraph`. */
	name: string | undefined;
	attrs: Record<string, unknown>;
	/** HTML and the blocks inside, in their order. */
	content: (string | WpBlock)[];
	/** As it stands in the text, with the comments around it. */
	source: string;
}

const delimiter =
	/^\s+(\/)?wp:([a-z][a-z0-9_-]*(?:\/[a-z][a-z0-9_-]*)?)(?:\s+(\{[\s\S]*\}))?\s*(\/)?$/;
/** Deeper ones stay plain HTML. */
const MOST_NESTED = 50;

function attributesOf(text: string | undefined): Record<string, unknown> {
	if (!text) return {};
	try {
		return JSON.parse(text) as Record<string, unknown>;
	} catch {
		return {};
	}
}

/**
 * Finds the blocks in a text. They are marked with comments: `<!-- wp:name {"a":1} -->` with
 * `<!-- /wp:name -->` after it, or `<!-- wp:name /-->` alone. WordPress escapes `--` in the
 * attributes, so the first `-->` is always the end.
 */
export function parseBlocks(text: string): WpBlock[] {
	const top: WpBlock = { name: undefined, attrs: {}, content: [], source: text };
	const open: { block: WpBlock; start: number }[] = [{ block: top, start: 0 }];
	const put = (piece: string | WpBlock) => {
		if (piece !== '') open.at(-1)!.block.content.push(piece);
	};
	const close = (end: number) => {
		const { block, start } = open.pop()!;
		block.source = text.slice(start, end);
		put(block);
	};
	let done = 0;
	let from = text.indexOf('<!--');
	while (from !== -1) {
		const end = text.indexOf('-->', from + 4);
		if (end === -1) break;
		const match = delimiter.exec(text.slice(from + 4, end));
		const after = end + 3;
		if (match) {
			const [, isEnd, short, attributes, isAlone] = match;
			const name = short!.includes('/') ? short! : `core/${short}`;
			put(text.slice(done, from));
			done = after;
			if (isEnd) {
				// Blocks that nobody closed end with the one around them. A stray end means nothing.
				if (open.some(({ block }) => block.name === name)) {
					while (open.at(-1)!.block.name !== name) close(from);
					close(after);
				}
			} else {
				const block = { name, attrs: attributesOf(attributes), content: [], source: '' };
				if (isAlone) put({ ...block, source: text.slice(from, after) });
				else if (open.length <= MOST_NESTED) open.push({ block, start: from });
			}
		}
		from = text.indexOf('<!--', after);
	}
	put(text.slice(done));
	while (open.length > 1) close(text.length);
	return top.content.map((piece) =>
		typeof piece === 'string'
			? { name: undefined, attrs: {}, content: [piece], source: piece }
			: piece,
	);
}
