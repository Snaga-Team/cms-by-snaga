/** What a value of JSON-LD can be here. */
export type JsonLdValue = string | number | JsonLdValue[] | { [name: string]: JsonLdValue };
/** One thing that search engines can read about a page. */
export interface JsonLd {
	'@context': 'https://schema.org';
	'@type': string;
	[name: string]: JsonLdValue;
}

/**
 * The tag for `<head>`. Without `<` no value can close the tag or open a comment in it, and for JSON
 * the escaped one is the same character.
 */
export const jsonLdScript = (value: JsonLd): string =>
	`<script type="application/ld+json">${JSON.stringify(value).replace(/</g, '\\u003c')}</` +
	'script>';
