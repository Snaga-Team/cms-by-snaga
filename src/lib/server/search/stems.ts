type Stem = (word: string) => string;

/** Rules of `@orama/stemmers`, by the language of a locale. Each is loaded when a site needs it. */
const languages: Record<string, () => Promise<{ stemmer: Stem }>> = {
	ar: () => import('@orama/stemmers/arabic'),
	bg: () => import('@orama/stemmers/bulgarian'),
	da: () => import('@orama/stemmers/danish'),
	de: () => import('@orama/stemmers/german'),
	el: () => import('@orama/stemmers/greek'),
	en: () => import('@orama/stemmers/english'),
	es: () => import('@orama/stemmers/spanish'),
	fi: () => import('@orama/stemmers/finnish'),
	fr: () => import('@orama/stemmers/french'),
	ga: () => import('@orama/stemmers/irish'),
	hi: () => import('@orama/stemmers/indian'),
	hu: () => import('@orama/stemmers/hungarian'),
	hy: () => import('@orama/stemmers/armenian'),
	id: () => import('@orama/stemmers/indonesian'),
	it: () => import('@orama/stemmers/italian'),
	lt: () => import('@orama/stemmers/lithuanian'),
	nb: () => import('@orama/stemmers/norwegian'),
	ne: () => import('@orama/stemmers/nepali'),
	nl: () => import('@orama/stemmers/dutch'),
	nn: () => import('@orama/stemmers/norwegian'),
	no: () => import('@orama/stemmers/norwegian'),
	pt: () => import('@orama/stemmers/portuguese'),
	ro: () => import('@orama/stemmers/romanian'),
	ru: () => import('@orama/stemmers/russian'),
	sr: () => import('@orama/stemmers/serbian'),
	sv: () => import('@orama/stemmers/swedish'),
	ta: () => import('@orama/stemmers/tamil'),
	tr: () => import('@orama/stemmers/turkish'),
	uk: () => import('@orama/stemmers/ukrainian'),
};

export interface FoundWord {
	/** What all forms of the word share. */
	stem: string;
	start: number;
	end: number;
}
export type ReadWords = (text: string) => FoundWord[];

/** Nobody types a longer word, and a text without spaces is one word. */
const LONGEST = 64;
const APOSTROPHE = /['’]/;

/**
 * Finds words of a text by the rules of its language. Without such rules a word is only equal to
 * itself. The index and the query go through the same function, so they always agree.
 */
export async function wordReader(locale: string): Promise<ReadWords> {
	const [language = ''] = locale.toLowerCase().split('-');
	const load = Object.hasOwn(languages, language) ? languages[language] : undefined;
	const { stemmer } = load ? await load() : { stemmer: (word: string) => word };
	const known = new Map<string, string>();
	const stemOf = (word: string) => {
		const plain = word.normalize('NFKC').toLocaleLowerCase(locale).replaceAll('ё', 'е');
		const before = known.get(plain);
		if (before !== undefined) return before;
		// «cafe» has to find «café». Marks of other scripts are letters there.
		const stem = (stemmer(plain) || plain)
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			// One letter can stand for a few words with spaces, such as ﷺ.
			.replace(/[^\p{L}\p{M}\p{N}]/gu, '')
			.slice(0, LONGEST);
		if (known.size > 50_000) known.clear();
		known.set(plain, stem);
		return stem;
	};
	return (text) => {
		const words: FoundWord[] = [];
		for (const { 0: word, index: start } of text.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)) {
			const end = start + word.length;
			// The rest of “it’s” and “l’article” says nothing.
			const isRest =
				word.length <= 2 &&
				(APOSTROPHE.test(text[start - 1] ?? '') || APOSTROPHE.test(text[end] ?? ''));
			const stem = isRest ? '' : stemOf(word);
			if (stem) words.push({ stem, start, end });
		}
		return words;
	};
}
