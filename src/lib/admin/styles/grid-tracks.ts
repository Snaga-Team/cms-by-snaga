/** Columns or rows of a grid, read from CSS and written back. */
export type Tracks =
	/** One for each size. Empty: the grid makes them as it needs. */
	| { kind: 'list'; sizes: string[] }
	/** As many as fit, none narrower than this. */
	| { kind: 'fit'; min: string }
	/** Names, `subgrid` and the like, which only CSS can say. */
	| { kind: 'custom' };

export const trackSizes = [
	'auto',
	'1fr',
	'2fr',
	'3fr',
	'25%',
	'33.33%',
	'50%',
	'66.67%',
	'75%',
	'100%',
	'min-content',
	'max-content',
	'minmax(0, 1fr)',
];
export const MOST_TRACKS = 24;

/** By spaces that are not inside brackets. */
function split(text: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let part = '';
	for (const letter of text) {
		if (letter === '(') depth++;
		else if (letter === ')') depth--;
		if (depth === 0 && /\s/.test(letter)) {
			if (part) parts.push(part);
			part = '';
		} else part += letter;
	}
	return part ? [...parts, part] : parts;
}

const fitting =
	/^repeat\(\s*auto-(?:fit|fill)\s*,\s*minmax\(\s*(?:min\(\s*([^(),]+?)\s*,\s*100%\s*\)|([^(),]+?))\s*,\s*1fr\s*\)\s*\)$/;

export function readTracks(css: string): Tracks {
	const text = css.trim();
	if (text === '' || text === 'none') return { kind: 'list', sizes: [] };
	const fit = fitting.exec(text);
	if (fit) return { kind: 'fit', min: (fit[1] ?? fit[2])! };
	const sizes: string[] = [];
	for (const part of split(text)) {
		const repeated = /^repeat\(\s*(\d+)\s*,(.+)\)$/s.exec(part);
		const inside = repeated ? split(repeated[2]!) : [part];
		if (inside.some((size) => /^(\[|repeat\(|subgrid|masonry)/.test(size)))
			return { kind: 'custom' };
		const times = repeated ? Number(repeated[1]) : 1;
		if (sizes.length + times * inside.length > 100) return { kind: 'custom' };
		for (let index = 0; index < times; index++) sizes.push(...inside);
	}
	return { kind: 'list', sizes };
}

export function writeTracks(tracks: Exclude<Tracks, { kind: 'custom' }>): string {
	// On a screen narrower than the column, the column takes the screen.
	if (tracks.kind === 'fit') return `repeat(auto-fit, minmax(min(${tracks.min}, 100%), 1fr))`;
	const { sizes } = tracks;
	if (sizes.length === 0) return 'none';
	return sizes.length > 1 && new Set(sizes).size === 1
		? `repeat(${sizes.length}, ${sizes[0]})`
		: sizes.join(' ');
}

/** New ones are like the last. */
export const withCount = (sizes: readonly string[], count: number, size: string): string[] =>
	Array.from({ length: count }, (_, index) => sizes[index] ?? sizes.at(-1) ?? size);

/** How wide it is in a small picture of the grid. */
export function shareOf(size: string): number {
	const [, number, unit] = /^([\d.]+)(fr|%|px)$/.exec(size) ?? [];
	if (!number) return 1;
	const share = Number(number) / (unit === 'fr' ? 1 : unit === '%' ? 33 : 200);
	return Math.min(Math.max(share, 0.2), 6);
}
