import { PAGES } from '../../admin-path.ts';
import type { BlueprintArea, RawField } from '../../blueprint-draft.ts';
import { count } from '../format.ts';

/** Groups of the list, in the order of the sidebar. */
export const blueprintGroups = ['Pages', 'Collections', 'Taxonomies', 'Globals', 'Navigation'];
export const groupOf = (area: BlueprintArea, owner: string) =>
	area === 'collections' && owner === PAGES
		? 'Pages'
		: area.charAt(0).toUpperCase() + area.slice(1);

/** `48 entries`. */
export function usesOf(area: BlueprintArea, owner: string, uses: number): string {
	if (area === 'fieldsets') return uses > 0 ? count(uses, 'blueprint') : 'Not used';
	if (area === 'collections') {
		return owner === PAGES ? count(uses, 'page') : count(uses, 'entry', 'entries');
	}
	return area === 'taxonomies' ? count(uses, 'term') : count(uses, 'locale');
}

/** Where the content of the blueprint is. */
export const ownerPath = (area: BlueprintArea, owner: string) =>
	area === 'collections' && owner === PAGES ? '/admin/pages' : `/admin/${area}/${owner}`;

/** Opens the builder at the field: `billing/city`. */
export const builderPath = (area: BlueprintArea, owner: string, field?: string) =>
	`/admin/blueprints/${area}/${owner}${field ? `?${new URLSearchParams({ field })}` : ''}`;

/** `1–12 rows` of a repeater. */
export function rowsOf({ min, max }: RawField): string {
	if (min && max) return min === max ? count(Number(max), 'row') : `${min}–${max} rows`;
	if (max) return `Up to ${count(Number(max), 'row')}`;
	return min ? `${min} or more rows` : 'Any number of rows';
}
