import { assetUses, defaultAlt, isImage } from '../../asset-types.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import { isSample } from '../../components.ts';
import { bindingsOf } from '../../bindings.ts';
import {
	ANCHOR,
	elementsIn,
	isComposition,
	isSearchList,
	labelOfNode,
	leftoversOf,
	own,
	SEARCH,
} from '../../composition.ts';
import { statesOf } from '../../conditions.ts';
import { seoHandles, socialHandles, type FieldError } from '../../field-types.ts';
import { indexHandles } from '../../indexing.ts';
import { formInside, isStructure, valuesInside } from '../../structure.ts';
import { findAssets } from '../assets/assets.ts';
import type { Asset } from '../assets/asset-schemas.ts';
import { listCollections } from '../storage/collections.ts';
import { collectionHandles, linkIn } from '../../relations.ts';
import { termIds } from '../../taxonomy.ts';
import { findTerms } from '../taxonomies/taxonomies.ts';
import { assetIdsIn, termIdsIn } from '../blueprints/references-in.ts';
import { imagesIn } from '../../rich-text.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import { originOf } from './entry-files.ts';
import type { EntryRef, Project } from './entry-types.ts';
import { readSettings } from '../settings/project-settings.ts';
import { findOn, listsOn, pagedOf, TEMPLATE_SCOPE } from '../visual/list-pages.ts';
import { listLiveEntries } from './live-entries.ts';
import { type Blockers } from './publishing.ts';
import type { PageIssue } from './page-checks-types.ts';

/** A property with a source has no control of its own, so its mistake belongs to the element. */
export const pathOf = ({ handle, prop, isBinding }: Omit<FieldError, 'message'>) =>
	prop === undefined || isBinding ? handle : `${handle}.${prop}`;
const LAYOUT = ['template', 'layout'];
const seoFieldHandles: readonly string[] = [...seoHandles, ...socialHandles, ...indexHandles];

export function toIssue(error: FieldError): PageIssue {
	const { handle, prop, isBinding, message } = error;
	const isElement = handle.includes('.') && prop === undefined;
	const check = isBinding
		? 'bindings'
		: isElement || LAYOUT.includes(handle)
			? 'structure'
			: seoFieldHandles.includes(handle)
				? 'seo'
				: 'fields';
	return { check, kind: 'error', path: pathOf(error), message };
}

type Values = Record<string, unknown>;

/** Why visitors would find nothing with the elements of this page. It stops nothing. */
async function findSearchWarnings(
	project: Project,
	entry: EntryRef & { data: Values },
	lists: Awaited<ReturnType<typeof listsOn>>,
): Promise<PageIssue[]> {
	const fields = await findOn(project, entry, SEARCH);
	const results = lists.filter(({ node }) => isSearchList(node));
	if (fields.length + results.length === 0) return [];
	const { data: settings } = await readSettings(project.root);
	const known = new Set((await listCollections(project.root)).map(({ handle }) => handle));
	const isChosen = (settings.search?.collections ?? []).some((handle) => known.has(handle));
	const live = (await listLiveEntries(project)).flatMap(({ entry: one }) =>
		one.locale === entry.locale ? one : [],
	);
	const issues: PageIssue[] = [];
	const add = (path: string, name: string, message: string) => {
		const where = path === TEMPLATE_SCOPE ? ' in the template' : '';
		issues.push({
			check: 'fields',
			kind: 'warning',
			path,
			message: `${name}${where}: ${message}`,
		});
	};
	for (const { node, path } of fields) {
		const own = path.endsWith(`.${node.id}`) ? `${path}.page` : path;
		const [collection = '', key = ''] = (linkIn(node.props?.page)?.entry ?? '').split('/');
		const isHere = collection === entry.collection && key === entry.key;
		const target = isHere
			? entry
			: live.find((one) => one.collection === collection && one.key === key);
		if (!target) {
			add(own, 'Search', 'it leads to no published page, so the site does not show it');
		} else if (
			!(isHere ? lists : await listsOn(project, target)).some(({ node }) => isSearchList(node))
		) {
			add(
				own,
				'Search',
				'the page with results has no Collection List with the source Search results',
			);
		}
	}
	if (!isChosen) {
		const { node, path } = [...results, ...fields][0]!;
		add(
			path,
			node.component === SEARCH ? 'Search' : 'Collection List',
			'no collections are searched. Choose them in Settings → General',
		);
	}
	return issues;
}

/** A link leads to the first element with its ID, so the others are never opened. */
async function findAnchorWarnings(
	project: Project,
	entry: EntryRef & { data: Values },
): Promise<PageIssue[]> {
	const seen = new Set<unknown>();
	return (await findOn(project, entry, ANCHOR)).flatMap(({ node, path }): PageIssue[] => {
		const id = node.props?.id;
		if (!id || own(bindingsOf(node), 'id')) return [];
		if (!seen.has(id)) {
			seen.add(id);
			return [];
		}
		const where = path === TEMPLATE_SCOPE ? ' in the template' : '';
		return [
			{
				check: 'structure',
				kind: 'warning',
				path: path.endsWith(`.${node.id}`) ? `${path}.id` : path,
				message: `Anchor${where}: another anchor on this page has the ID ${id} too, so links open only the first one`,
			},
		];
	});
}

/** What is worth a look and stops nothing: data the site no longer shows, and pictures without alt. */
export async function findWarnings(
	project: Project,
	ref: EntryRef,
	{ blueprint, data }: Pick<Blockers, 'blueprint' | 'data'>,
): Promise<PageIssue[]> {
	const { locale } = ref;
	const files = await findAssets(project.root, assetIdsIn(data));
	const collections = new Set((await listCollections(project.root)).map(({ handle }) => handle));
	const lacksAlt = (file: Asset | undefined) =>
		file !== undefined && isImage(file.type) && !defaultAlt(file, locale, originOf(project)).trim();
	const issues: PageIssue[] = [];
	const visit = (fields: readonly Field[], values: Values, start: string, place: string) => {
		const states = statesOf({ fields: [...fields] }, values);
		for (const field of fields) {
			const value = values[field.handle];
			if (states.get(field.handle)?.hidden) continue;
			const path = `${start}${field.handle}`;
			const label = `${place}${field.label}`;
			if (field.type === 'assets' || field.type === 'rich_text') {
				for (const { asset, alt } of field.type === 'assets' ? assetUses(value) : imagesIn(value)) {
					const file = files.get(asset);
					if (alt?.trim() || !lacksAlt(file)) continue;
					issues.push({
						check: 'accessibility',
						kind: 'warning',
						path,
						message: `${label}: ${file!.name} has no alternative text`,
					});
				}
			} else if (field.type === 'collection') {
				if (collectionHandles(value).every((handle) => collections.has(handle))) continue;
				issues.push({
					check: 'fields',
					kind: 'warning',
					path,
					message: `${label}: the collection no longer exists, so the site shows nothing here`,
				});
			} else if (isStructure(field)) {
				valuesInside(field.type, value).forEach((inside, index) => {
					const isGroup = field.type === 'group';
					const row = isGroup ? '' : `, row ${index + 1}`;
					const name = isGroup ? '' : `${index}.`;
					visit(formInside(field).fields, inside, `${path}.${name}`, `${label}${row}: `);
				});
			} else if (field.type === 'visual_editor' && isComposition(value)) {
				for (const { node } of elementsIn(value)) {
					const info = own(field.components, node.component);
					if (!info) continue;
					const name = labelOfNode(field.components, node);
					const lost = Object.keys(leftoversOf(info, node).props);
					if (lost.length > 0) {
						issues.push({
							check: 'structure',
							kind: 'warning',
							path: `${path}.${node.id}`,
							message: `${name} no longer has ${lost.map(labelFrom).join(', ')}. The data is retained, but the site does not show it`,
						});
					}
					// What a source gives is described where the source is.
					const bound = bindingsOf(node);
					const fields = info.fields.filter(({ handle }) => !own(bound, handle));
					for (const { handle, label } of fields) {
						if (!isSample(node, handle)) continue;
						issues.push({
							check: 'fields',
							kind: 'warning',
							path: `${path}.${node.id}.${handle}`,
							message: `${name}: ${label} is still the sample text`,
						});
					}
					visit(fields, node.props ?? {}, `${path}.${node.id}.`, `${name}: `);
				}
			}
		}
	};
	visit(blueprint.fields, data, '', '');
	// Two in the elements of the page itself are an error already.
	const lists = await listsOn(project, { ...ref, data });
	const known = await findTerms(project.root, termIdsIn(lists.map(({ node }) => node.props)));
	for (const { node, path } of lists) {
		if (isSearchList(node)) continue;
		const gone = termIds(node.props?.terms).filter((id) => !known.has(id)).length;
		if (gone === 0) continue;
		const isOwn = path !== TEMPLATE_SCOPE;
		issues.push({
			check: 'fields',
			kind: 'warning',
			path: isOwn && path.endsWith(`.${node.id}`) ? `${path}.terms` : path,
			message: `Collection List${isOwn ? '' : ' in the template'}: ${gone === 1 ? 'a chosen term no longer exists' : `${gone} chosen terms no longer exist`}. Choose others, or the list can stay without entries`,
		});
	}
	issues.push(...(await findSearchWarnings(project, { ...ref, data }, lists)));
	issues.push(...(await findAnchorWarnings(project, { ...ref, data })));
	const [, ...others] = pagedOf(lists);
	for (const { path } of others) {
		issues.push({
			check: 'structure',
			kind: 'warning',
			path,
			message:
				'Collection List: another list on this page has pages, so this one shows only its first entries. Look in the template and in shared sections too',
		});
	}
	return issues;
}
