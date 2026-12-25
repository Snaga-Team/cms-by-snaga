/** The accent of the admin. Shared by the server, which checks it, and the admin, which shows it. */
export const accentPattern = /^#[0-9a-f]{6}$/i;

/** Copies of `theme.css`: contrast has to be counted where no CSS is. */
const surfaces = { page: '#f5f5f5', darkCard: '#171717', darkSecondary: '#262626' };
/** The primary color of Snaga in `theme.css`. */
export const SNAGA_ACCENT = '#c0471a';

const channels = (color: string) =>
	[1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));

function luminance(color: string): number {
	const [red, green, blue] = channels(color).map((channel) => {
		const share = channel / 255;
		return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
/** As WCAG counts it: from 1 to 21. */
export function contrast(one: string, other: string): number {
	const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [
		number,
		number,
	];
	return (light + 0.05) / (dark + 0.05);
}

/** For text. */
const READABLE = 4.5;
/** For the edge of a button and the line under a tab. */
const VISIBLE = 3;

/** Why the color cannot be the accent. Undefined when it can. */
export function accentProblem(color: string): string | undefined {
	if (!accentPattern.test(color)) return 'Write the color as six digits, such as #1d4ed8';
	// The accent is a text on the page and stands behind white text, which is easier to read.
	return contrast(color, surfaces.page) < READABLE
		? 'This color is too light: text in it and on it is hard to read. Choose a darker one.'
		: undefined;
}

/** As light as it takes to stand out from a dark surface. */
function lighten(color: string, surface: string, needed: number): string {
	for (let share = 0; share < 1; share += 0.01) {
		const mixed = `#${channels(color)
			.map((channel) => Math.round(channel + (255 - channel) * share))
			.map((channel) => channel.toString(16).padStart(2, '0'))
			.join('')}`;
		if (contrast(mixed, surface) >= needed) return mixed;
	}
	return '#ffffff';
}

/** Variables of `theme.css` for a color that `accentProblem` has nothing against. */
export function accentVariables(color: string): Record<string, string> {
	const dark = lighten(color, surfaces.darkCard, VISIBLE);
	const primary = `light-dark(${color}, ${dark})`;
	return {
		'--primary': primary,
		'--primary-hover': `color-mix(in oklab, ${primary} 88%, black)`,
		'--primary-text': `light-dark(${color}, ${lighten(color, surfaces.darkSecondary, READABLE)})`,
		'--sidebar-primary': primary,
	};
}
