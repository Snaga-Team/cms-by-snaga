import { LOCAL } from '../../composition.ts';

/** Names of everything that content can lead to. Without a list the CMS could not read it. */
export interface Targets {
	entry?: ReadonlySet<string>;
	term?: ReadonlySet<string>;
	form?: ReadonlySet<string>;
	asset?: ReadonlySet<string>;
	entries_of?: ReadonlySet<string>;
}
export interface LostLink {
	path: string;
	message: string;
}
const kinds: Record<keyof Targets, { shape: RegExp; what: string }> = {
	entry: { shape: /^[\w-]+\/[a-z0-9-]+$/, what: 'entry' },
	term: { shape: /^[\w-]+\/[a-z0-9-]+$/, what: 'term' },
	form: { shape: /^[\w-]+$/, what: 'form with the id' },
	asset: { shape: /^[\w-]+$/, what: 'file with the id' },
	entries_of: { shape: /^[\w-]+$/, what: 'collection' },
};
type Values = Record<string, unknown>;
const isObject = (value: unknown): value is Values =>
	!!value && typeof value === 'object' && !Array.isArray(value);
const isElement = (value: Values) =>
	typeof value.id === 'string' && typeof value.component === 'string';

/** Links in the values of a file, however deep. All of them are items of lists. */
export function lostLinks(value: unknown, targets: Targets, path: string[] = []): LostLink[] {
	if (Array.isArray(value)) {
		return value.flatMap((item) => {
			if (!isObject(item)) return lostLinks(item, targets, path);
			const own = Object.entries(kinds).flatMap(([kind, { shape, what }]): LostLink[] => {
				const known = targets[kind as keyof Targets];
				const name = item[kind];
				if (!known || typeof name !== 'string' || !shape.test(name) || known.has(name)) return [];
				return [{ path: path.join('.'), message: `There is no ${what} “${name}”` }];
			});
			return [...own, ...lostLinks(item, targets, path)];
		});
	}
	if (!isObject(value)) return [];
	const at = isElement(value) ? [String(value.id)] : path;
	return Object.entries(value).flatMap(([key, one]) =>
		// The CMS keeps old values here to compare with.
		key === 'translated_from'
			? []
			: lostLinks(one, targets, ['props', 'slots', LOCAL].includes(key) ? at : [...at, key]),
	);
}
function idsIn(value: unknown): string[] {
	if (Array.isArray(value)) return value.flatMap(idsIn);
	if (!isObject(value)) return [];
	return [...(isElement(value) ? [String(value.id)] : []), ...Object.values(value).flatMap(idsIn)];
}
/** Texts of a translation for elements that the original does not have. */
export function lostTranslations(own: Values, origin: Values): LostLink[] {
	return Object.entries(own).flatMap(([field, value]) => {
		const texts = isObject(value) ? value[LOCAL] : undefined;
		if (!isObject(texts)) return [];
		const ids = new Set(idsIn(origin[field]));
		return Object.keys(texts)
			.filter((id) => !ids.has(id))
			.map((id) => ({
				path: `${field}.${id}`,
				message: `The original has no element “${id}”, so this translation is not shown`,
			}));
	});
}
