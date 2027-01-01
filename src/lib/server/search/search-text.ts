import { statesOf } from '../../conditions.ts';
import type { Tab } from '../../field-types.ts';
import { linkIn } from '../../relations.ts';
import { textOf } from '../../rich-text.ts';
import { valueAt } from '../../structure.ts';
import { typeError, isEmpty } from '../blueprints/field-checks.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { Project } from '../content/entry-types.ts';
import type { LiveValues } from '../content/live-entries.ts';
import { findTermsIn } from '../taxonomies/public-terms.ts';

interface Place {
	/** Path to the values: `slides.0`. */
	at?: string;
	tabs?: readonly Tab[] | undefined;
	/** Fields that the form does not show are not told either. */
	skipsHidden?: boolean;
	/** The text of a field with elements. */
	readElements?: (path: string) => Promise<string>;
}

/**
 * What visitors can read in the values of these fields: texts, names of links and of terms. Not
 * addresses, code and values to choose from, which a page does not show as they are.
 */
export async function textIn(
	project: Project,
	fields: readonly Field[],
	entry: LiveValues,
	{ at = '', tabs, skipsHidden = false, readElements }: Place = {},
): Promise<string> {
	const values = (at ? valueAt(entry.data, at) : entry.data) as Record<string, unknown>;
	const states = skipsHidden ? statesOf({ fields: [...fields], tabs }, values) : undefined;
	const texts: string[] = [];
	for (const field of fields) {
		const path = at ? `${at}.${field.handle}` : field.handle;
		const value = valueAt(entry.data, path);
		if (states?.get(field.handle)?.hidden || isEmpty(value) || typeError(field, value)) continue;
		const inside = (at: string, fields: readonly Field[]) =>
			textIn(project, fields, entry, { at, skipsHidden, ...(readElements && { readElements }) });
		switch (field.type) {
			case 'text':
				if (field.format !== 'url') texts.push(value as string);
				break;
			case 'textarea':
				texts.push(value as string);
				break;
			case 'rich_text':
				texts.push(textOf(value));
				break;
			case 'link':
				texts.push(linkIn(value)?.label ?? '');
				break;
			case 'taxonomy':
				texts.push(...(await findTermsIn(project, entry, path)).map(({ title }) => title));
				break;
			case 'group':
				texts.push(await inside(path, field.fields));
				break;
			case 'repeater':
				for (const index of (value as unknown[]).keys()) {
					texts.push(await inside(`${path}.${index}`, field.fields));
				}
				break;
			case 'visual_editor':
				if (readElements) texts.push(await readElements(path));
		}
	}
	return texts.filter(Boolean).join('\n');
}
