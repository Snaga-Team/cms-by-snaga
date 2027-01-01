/**
 * Constructors that keep the layout of a page in its text: their blocks and shortcodes are named
 * by these prefixes. The name is for people, so it is the product's own.
 */
const prefixes: [RegExp, string][] = [
	[/^kadence\//, 'Kadence'],
	[/^vc_/, 'WPBakery'],
	[/^et_pb_/, 'Divi'],
	[/^fusion_/, 'Avada'],
	[/^av_/, 'Enfold'],
	[/^cs_/, 'Cornerstone'],
	[/^tatsu_/, 'Tatsu'],
	[/^mk_/, 'Jupiter'],
];

/** The constructor that a block or a shortcode belongs to, if it is one. */
export const builderOf = (name: string): string | undefined =>
	prefixes.find(([pattern]) => pattern.test(name))?.[1];
