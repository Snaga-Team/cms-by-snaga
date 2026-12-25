import type { Texts } from '../taxonomy.ts';
import { changesOf, rebase, type Values } from '../merge.ts';

/** Texts by field and locale. In a form the keys are `title.en`. */
export const flatTexts = (texts: Record<string, Texts>): Values =>
	Object.fromEntries(
		Object.entries(texts).flatMap(([name, byLocale]) =>
			Object.entries(byLocale).map(([locale, text]) => [`${name}.${locale}`, text]),
		),
	);

/** Only the edited texts, in the shape of the server. An empty one removes the text. */
export function editedTexts(base: Values, values: Values): Record<string, Texts> {
	const texts: Record<string, Texts> = {};
	for (const [key, value] of Object.entries(changesOf(base, values))) {
		const [name, locale] = key.split('.') as [string, string];
		(texts[name] ??= {})[locale] = String(value ?? '');
	}
	return texts;
}

/** Takes what is on the server now and keeps the edits. `clashes` says who else edited, by key. */
export function adoptTexts(base: Values, values: Values, theirs: Values) {
	const merged = rebase(base, values, theirs);
	const clashes = merged.conflicts.map((key) => [
		key,
		theirs[key]
			? `Now it is “${theirs[key]}”. Saving replaces it with your text.`
			: 'Someone removed this text. Saving brings yours back.',
	]);
	return {
		values: merged.values,
		clashes: Object.fromEntries(clashes) as Record<string, string>,
	};
}
