import type { UseRow } from '../../server/assets/uses.ts';
import { count } from '../format.ts';

/** One place of a form: the same field of the same page in all its locales. */
interface FormPlace extends UseRow {
	locales: string[];
	isLive: boolean;
}

export function placesOf(uses: readonly UseRow[]): FormPlace[] {
	const places = new Map<string, FormPlace>();
	for (const use of uses) {
		const name = `${use.collection}/${use.key}/${use.field}`;
		const known = places.get(name) ?? { ...use, locales: [], isLive: false };
		if (!known.locales.includes(use.locale)) known.locales.push(use.locale);
		known.isLive ||= use.version === 'live';
		places.set(name, known);
	}
	return [...places.values()];
}

/** `Used on 3 pages`. A global set or a template is not a page. */
export function usedOn(uses: readonly UseRow[]): string {
	const names = new Set(uses.map(({ collection, key }) => `${collection}/${key}`));
	const isPages = uses.every(({ collection }) => !collection.startsWith('@'));
	return isPages ? `Used on ${count(names.size, 'page')}` : `Used in ${count(names.size, 'place')}`;
}
