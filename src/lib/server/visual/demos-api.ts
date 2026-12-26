import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
	BODY,
	compositionErrors,
	compositionProblem,
	own,
	PAGE_BODY,
	SHARED,
	type CompositionNode,
} from '../../composition.ts';
import { DEMO_ROOT, placeDemo } from '../../demo.ts';
import { canSection } from '../access/access.ts';
import type { ApiContext } from '../api-context.ts';
import { toRow } from '../assets/asset-answers.ts';
import { checkFields } from '../blueprints/field-checks.ts';
import { assetIdsIn } from '../blueprints/references-in.ts';
import { CLOSED_TERMS, knowsTerms } from '../content/content-errors.ts';
import { originOf } from '../content/entry-files.ts';
import { readChoices } from '../content/entry-view.ts';
import { findMentioned } from '../content/mentioned.ts';
import { namesIn, relatedChoices, relatedProblem, sourceProblem } from '../content/related.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { findStyleUsage } from '../styles/style-impact.ts';
import { styleErrors } from '../styles/styles.ts';
import { nameOf } from '../taxonomies/taxonomies.ts';
import { componentsOf } from './components.ts';
import type { ComponentList, ComponentView, DemoPreview } from './demo-types.ts';
import { keepDemo, maySeeComponents, tabPattern } from './demos.ts';

/** Places for something else: alone they show nothing. */
const NOT_LISTED = [BODY, PAGE_BODY, SHARED];

const demoSchema = z.strictObject({
	tab: z.string().regex(tabPattern),
	props: z.record(z.string(), z.unknown()),
	slots: z.record(z.string(), z.array(z.custom<CompositionNode>())),
});

/** `components…`: what elements there are, and how one looks with values that are never saved. */
export async function handleComponentsApi({
	project,
	auth,
	access,
	userId,
	request,
	path,
}: Pick<ApiContext, 'project' | 'auth' | 'access' | 'userId' | 'request' | 'path'>) {
	const { method } = request;
	const [, handle, action, ...rest] = path.split('/');
	if (rest.length > 0 || !(await maySeeComponents(project, access))) return notFound();
	const { root } = project;
	const components = componentsOf(root);
	if (handle === undefined) {
		if (method !== 'GET') return notFound();
		// Those of the site first: the others are the same everywhere.
		const names = new Set([
			...Object.keys(project.config.components ?? {}),
			...Object.keys(components),
		]);
		return json({
			components: [...names]
				.filter((name) => !NOT_LISTED.includes(name))
				.map((name) => [name, components[name]!] as const)
				.map(([handle, { label, group, icon, description }]) => ({
					handle,
					label,
					group,
					icon,
					description,
				})),
		} satisfies ComponentList);
	}
	const info = NOT_LISTED.includes(handle) ? undefined : own(components, handle);
	if (!info) return notFound();
	const locale = originOf(project);

	if (action === undefined && method === 'GET') {
		const blueprint = { title: info.label, fields: info.fields };
		return json({
			handle,
			components,
			locale,
			...(await relatedChoices(project, access, auth, blueprint, locale, userId)),
			choices: canSection(access, 'taxonomies', 'view')
				? await readChoices(root, blueprint, locale, locale)
				: undefined,
			seesLibrary: canSection(access, 'assets', 'view'),
		} satisfies ComponentView);
	}
	if (action === 'usage' && method === 'GET') {
		const { usage } = await findStyleUsage(project, access, 'components', handle);
		const seesLayouts = canSection(access, 'templates', 'view');
		return json({ ...usage, ...(!seesLayouts && { templates: [], sections: [] }) });
	}
	if (action !== 'preview' || method !== 'POST') return notFound();

	const body = await readBody(request, demoSchema);
	if (body.response) return body.response;
	const { tab, ...sent } = body.data;
	const node = { id: DEMO_ROOT, component: handle, ...sent };
	const problem = compositionProblem([node]);
	if (problem) return apiError(422, 'invalid', `The component ${problem}`, { errors: [] });
	const errors = compositionErrors(
		// What it has to be inside of is put around it later.
		{ ...components, [handle]: { ...info, parents: undefined } },
		[node],
		'draft',
		(fields, props) => checkFields({ fields }, props, 'draft'),
		styleErrors,
	);
	if (errors.length > 0) {
		return apiError(422, 'invalid', errors[0]!.message, {
			errors: errors.map(({ handle: id, prop, message }) => ({
				handle: id === DEMO_ROOT && prop !== undefined ? prop : '',
				message: message.startsWith(`${info.label}: `)
					? message.slice(info.label.length + 2)
					: message,
			})),
		});
	}

	// The page would show what the values name. What the developer has put there is open to everybody.
	const known = Object.values(components);
	if (!knowsTerms(access, sent, known)) return forbidden(CLOSED_TERMS);
	const knownFiles = assetIdsIn(known);
	if (
		!canSection(access, 'assets', 'view') &&
		[...assetIdsIn(sent)].some((id) => !knownFiles.has(id))
	) {
		return forbidden('One of the chosen files is closed to your role.');
	}
	const closed =
		(await relatedProblem(project, access, auth, userId, [sent], async () => [known])) ??
		(await sourceProblem(project, access, sent, known));
	if (closed) return forbidden(closed);

	const { files, terms } = await findMentioned(root, sent);
	return json({
		href: keepDemo(project, userId, handle, tab, placeDemo(components, handle, sent)),
		files: [...files.values()].map(toRow),
		terms: [...terms].map(([id, term]) => ({ id, name: nameOf(term, locale, locale) })),
		...(await namesIn(project, access, auth, [sent], locale)),
	} satisfies DemoPreview);
}
