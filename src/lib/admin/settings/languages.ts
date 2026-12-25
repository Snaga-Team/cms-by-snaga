import { knownLanguageName } from '../../language-names.ts';

/** Variants of a language that sites have most often. */
const variants = [
	...['de-AT', 'de-CH', 'en-AU', 'en-CA', 'en-GB', 'en-IE', 'en-IN', 'en-NZ', 'en-US', 'es-AR'],
	...['es-CL', 'es-CO', 'es-ES', 'es-MX', 'es-US', 'fr-BE', 'fr-CA', 'fr-CH', 'it-CH', 'nl-BE'],
	...['pt-BR', 'pt-PT', 'zh-CN', 'zh-HK', 'zh-TW'],
];
const letters = [...'abcdefghijklmnopqrstuvwxyz'];

/** All locales that a site can have, by their English name. Old codes give way to the new ones. */
export const languages: string[] = [
	...letters
		.flatMap((one) => letters.map((other) => one + other))
		.filter((code) => knownLanguageName(code) && Intl.getCanonicalLocales(code)[0] === code),
	...variants,
].sort((a, b) => knownLanguageName(a)!.localeCompare(knownLanguageName(b)!, 'en'));
