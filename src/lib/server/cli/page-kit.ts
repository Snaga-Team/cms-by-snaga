import { isImage } from '../../asset-types.ts';
import { CHILDREN } from '../../composition.ts';
import { ROOT } from '../../styles.ts';
import { listContainers, readLibrary } from '../assets/assets.ts';
import { DiskError } from '../assets/s3.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { Project } from '../content/entry-types.ts';
import { listSets } from '../globals/globals.ts';
import { readShared } from '../styles/shared-styles.ts';
import { SECTIONS_KIND } from '../templates/templates.ts';
import { componentsOf } from '../visual/components.ts';
import { writeCss } from './short-css.ts';
import { mainField } from './short-form.ts';

/** Enough to choose from: a library can have thousands of files. */
const MOST_PICTURES = 40;

/** `variant=primary/secondary`, `items[text, note]`: what an agent has to know to fill it. */
function describeField(field: Field): string {
	const { handle } = field;
	const mark = 'required' in field && field.required ? '*' : '';
	if (field.type === 'select') {
		return `${handle}${mark}=${field.options.map(({ value }) => value).join('/')}`;
	}
	if (field.type === 'repeater') {
		return `${handle}${mark}[${field.fields.map(describeField).join(', ')}]`;
	}
	const isPlain = ['text', 'textarea', 'code'].includes(field.type);
	return `${handle}${mark}${isPlain ? '' : `:${field.type}`}`;
}

/** Everything that a page can be made of. `word`: only what has it in its name. */
export async function describeKit(project: Project, word = '') {
	const { root } = project;
	const fits = (...names: (string | undefined)[]) =>
		names.some((name) => name?.toLowerCase().includes(word.toLowerCase()));
	const { classes, variables } = await readShared(root, 'live');
	const all = componentsOf(root);
	const pictures: { id: string; name: string; size: string; alt?: string }[] = [];
	const closed: string[] = [];
	for (const container of await listContainers(root)) {
		try {
			for (const asset of (await readLibrary(root, container)).assets) {
				const { id, type, folder, name, width, height } = asset;
				if (!isImage(type) || !fits(name, folder)) continue;
				const alt = Object.values(asset.alt ?? {}).find(Boolean);
				pictures.push({
					id,
					name: [container.handle, folder, name].filter(Boolean).join('/'),
					size: `${width}×${height}`,
					...(alt && { alt }),
				});
			}
		} catch (error) {
			// Its storage does not answer from here. The rest is still of use.
			if (!(error instanceof DiskError)) throw error;
			closed.push(container.handle);
		}
	}
	return {
		classes: [...classes]
			.filter(([handle]) => fits(handle))
			.map(([handle, { styles }]) => ({ handle, css: writeCss(styles) ?? JSON.stringify(styles) })),
		components: Object.entries(all)
			.filter(([handle]) => fits(handle))
			.map(([handle, { fields, slots, styles }]) => {
				const main = mainField(all, handle)?.handle;
				return {
					handle,
					...(main && { main }),
					fields: fields
						.toSorted((a, b) => Number(b.handle === main) - Number(a.handle === main))
						.map(describeField),
					slots: Object.keys(slots),
					parts: Object.keys(styles),
				};
			}),
		variables: [...variables]
			.filter(([handle]) => fits(handle))
			.map(([handle, { group, value, dark, font }]) => ({
				handle,
				group,
				value: font ? 'font' : value,
				...(dark && { dark }),
			})),
		sections: (await listSets(root, SECTIONS_KIND))
			.map(({ handle }) => handle)
			.filter((handle) => fits(handle)),
		pictures: pictures.slice(0, MOST_PICTURES),
		morePictures: Math.max(0, pictures.length - MOST_PICTURES),
		closed,
	};
}

export function showKit(kit: Awaited<ReturnType<typeof describeKit>>): string {
	const { classes, components, variables, sections, pictures, morePictures, closed } = kit;
	const part = (title: string, lines: string[]) =>
		lines.length > 0 ? [[title, ...lines].join('\n')] : [];
	return [
		...part(
			'CLASSES',
			classes.map(({ handle, css }) => `${handle}: ${css}`),
		),
		...part(
			'COMPONENTS (component: value of its first key, others by name. * is required, a link is written as “to”, [children] has elements inside)',
			components.map(({ handle, main, fields, slots, parts }) => {
				const others = slots.filter((slot) => slot !== CHILDREN);
				const styled = parts.filter((one) => one !== ROOT);
				return [
					`${handle}:${main ? '' : ' —'} ${fields.join(', ')}`.trimEnd(),
					slots.includes(CHILDREN) && '[children]',
					others.length > 0 && `[slots: ${others.join(', ')}]`,
					styled.length > 0 && `[parts: ${styled.join(', ')}]`,
				]
					.filter(Boolean)
					.join(' ');
			}),
		),
		...part(
			'VARIABLES ($name in css)',
			variables.map(
				({ handle, group, value, dark }) =>
					`${handle}: ${value}${dark ? `, dark ${dark}` : ''} (${group})`,
			),
		),
		...part('SHARED SECTIONS', sections),
		...part('PICTURES', [
			...pictures.map(
				({ id, name, size, alt }) => `${id}: ${name} ${size}${alt ? ` “${alt}”` : ''}`,
			),
			...(morePictures > 0 ? [`and ${morePictures} more: page kit <part of a name>`] : []),
			...closed.map((handle) => `The storage of ${handle} did not answer`),
		]),
	].join('\n\n');
}
