import { assetUses, defaultAlt, isImage } from '../../asset-types.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import { isSample } from '../../components.ts';
import { bindingsOf } from '../../bindings.ts';
import { elementsIn, isComposition, labelOfNode, leftoversOf, own } from '../../composition.ts';
import { statesOf } from '../../conditions.ts';
import { seoHandles, socialHandles } from '../../field-types.ts';
import { indexHandles } from '../../indexing.ts';
import { formInside, isStructure, valuesInside } from '../../structure.ts';
import { findAssets, type Asset } from '../assets/assets.ts';
import { assetIdsIn } from '../blueprints/references-in.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { originOf, type Project } from './entry-files.ts';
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

/** What is worth a look and stops nothing: data the site no longer shows, and pictures without alt. */
export async function findWarnings(
	project: Project,
	locale: string,
	{ blueprint, data }: Pick<Blockers, 'blueprint' | 'data'>,
): Promise<PageIssue[]> {
	const files = await findAssets(project.root, assetIdsIn(data));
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
			if (field.type === 'assets') {
				for (const { asset, alt } of assetUses(value)) {
					const file = files.get(asset);
					if (alt?.trim() || !lacksAlt(file)) continue;
					issues.push({
						check: 'accessibility',
						kind: 'warning',
						path,
						message: `${label}: ${file!.name} has no alternative text`,
					});
				}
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
	return issues;
}
