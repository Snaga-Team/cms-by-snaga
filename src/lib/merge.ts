import { assetUses } from './asset-types.ts';
import {
	collectionHandles,
	collectionName,
	entryIds,
	formIds,
	linkIn,
	userIds,
} from './relations.ts';
import { isRichText, textOf } from './rich-text.ts';
import { labelFrom } from './blueprint-draft.ts';
import { isComposition, isLocalPage, LOCAL, showComposition, showStyles } from './composition.ts';
import { isValues } from './structure.ts';
import { termIds } from './taxonomy.ts';
import { isEmpty } from './is-empty.ts';

export type Values = Record<string, unknown>;

/** An empty field and a missing one are the same: neither is stored. */
export function same(a: unknown, b: unknown): boolean {
	if (isEmpty(a) || isEmpty(b)) return isEmpty(a) && isEmpty(b);
	return a === b || JSON.stringify(a) === JSON.stringify(b);
}

const handlesOf = (...all: Values[]) => [...new Set(all.flatMap(Object.keys))];

/** By the id of a file, a term, an entry or an account. */
export type Names = Record<string, { name: string }>;

function showLink(value: unknown, names: Names): string | undefined {
	const link = linkIn(value);
	const parts = ['url', 'entry', 'term', 'asset', 'label', 'new_tab', 'nofollow', 'sponsored'];
	// A row of a repeater can have a field named `url` too.
	if (!link || Object.keys(link).some((name) => !parts.includes(name))) return undefined;
	if (!('url' in link || link.label !== undefined || 'new_tab' in link)) {
		return undefined;
	}
	const id = link.entry ?? link.term ?? link.asset;
	return [
		id === undefined ? link.url : (names[id]?.name ?? `Unknown ${id}`),
		link.label && `Label: ${link.label}`,
		link.new_tab && 'New tab',
		link.nofollow && 'No follow',
		link.sponsored && 'Sponsored',
	]
		.filter(Boolean)
		.join(' · ');
}

const showParts = (values: Values, names: Names): string[] =>
	Object.entries(values)
		.filter(([, value]) => !isEmpty(value))
		.map(([handle, value]) => `${labelFrom(handle)}: ${showValue(value, names)}`);

export function showValue(value: unknown, names: Names = {}): string {
	if (isEmpty(value)) return 'Empty';
	if (typeof value === 'boolean') return value ? 'On' : 'Off';
	if (isRichText(value)) {
		return textOf(value, ({ asset, alt, caption }) =>
			[`Image: ${names[asset]?.name ?? `unknown file ${asset}`}`, alt && `Alt: ${alt}`, caption]
				.filter(Boolean)
				.join(' · '),
		);
	}
	if (isComposition(value)) return showComposition(value, (props) => showParts(props, names));
	if (isLocalPage(value)) {
		return Object.values(value[LOCAL])
			.map(({ props = {}, styles }) =>
				[...showParts(props, names), ...showStyles(styles)].join(' · '),
			)
			.join('\n');
	}
	const link = showLink(value, names);
	if (link !== undefined) return link;
	const uses = assetUses(value);
	if (uses.length > 0) {
		return uses
			.map(({ asset, alt, crop }) =>
				[
					names[asset]?.name ?? `Unknown file ${asset}`,
					alt && `Alt: ${alt}`,
					crop && `Crop: ${crop.width}% wide from ${crop.x}%, ${crop.y}%`,
				]
					.filter(Boolean)
					.join(' · '),
			)
			.join('\n');
	}
	const terms = termIds(value);
	if (terms.length > 0)
		return terms.map((id) => names[id]?.name ?? `Unknown term ${id}`).join('\n');
	const collections = collectionHandles(value);
	if (collections.length > 0) {
		// The handle would say what is closed to this person.
		return collections
			.map((handle) => names[collectionName(handle)]?.name ?? 'Closed or deleted collection')
			.join('\n');
	}
	const others = [...entryIds(value), ...userIds(value), ...formIds(value)];
	if (others.length > 0) return others.map((id) => names[id]?.name ?? `Unknown ${id}`).join('\n');
	if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
		return value.join(', ');
	}
	if (isValues(value)) return showParts(value, names).join('\n');
	if (Array.isArray(value) && value.every(isValues)) {
		return value
			.map((row, index) => `${index + 1}. ${showParts(row, names).join(' · ') || 'Empty'}`)
			.join('\n');
	}
	return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

/** What to send to the server: only the edited fields, `null` for a cleared one. */
export function changesOf(base: Values, mine: Values): Values {
	return Object.fromEntries(
		handlesOf(base, mine)
			.filter((handle) => !same(base[handle], mine[handle]))
			.map((handle) => [handle, isEmpty(mine[handle]) ? null : mine[handle]]),
	);
}

/**
 * Moves my edits from `base` to `theirs`. A field that only one side changed takes that change.
 * When both changed it differently, it is a conflict, and `values` keeps my version.
 */
export function rebase(base: Values, mine: Values, theirs: Values) {
	const values: Values = {};
	const conflicts: string[] = [];
	for (const handle of handlesOf(base, mine, theirs)) {
		const changed = !same(base[handle], mine[handle]);
		const value = changed ? mine[handle] : theirs[handle];
		if (value !== undefined) values[handle] = value;
		if (changed && !same(base[handle], theirs[handle]) && !same(mine[handle], theirs[handle])) {
			conflicts.push(handle);
		}
	}
	return { values, conflicts };
}
