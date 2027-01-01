import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { stylesOf } from '../../styles.ts';
import { fontValueSchema, variableGroupSchema } from '../../theme-config.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { listCollections } from '../storage/collections.ts';
import { componentsOf } from '../visual/components.ts';
import { HOME } from '../content/entry-files.ts';
import type { EntryData, Project, SeenVersions, Versions } from '../content/entry-types.ts';
import { readYaml } from '../storage/files.ts';
import { requireNoErrors, SetConflictError } from '../globals/global-changes.ts';
import { chooseSamples, listSamples } from '../globals/samples.ts';
import { globalsError } from '../globals/set-answers.ts';
import type { SampleChoices, SetSample } from '../globals/globals-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { NotEditorError, requireEditor, useLease } from '../templates/leases.ts';
import { keepTrial } from '../visual/preview.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import {
	baseStyles,
	classStyles,
	hasValue,
	isStyleKind,
	listStyles,
	loadStyle,
	STYLES,
	themeOf,
	titleOfStyle,
	variableFrom,
	type StyleKind,
} from './shared-styles.ts';
import {
	createStyle,
	deleteStyle,
	discardStyle,
	hasStyle,
	publishStyle,
	publishVariables,
	requireDefinition,
	saveStyle,
} from './style-changes.ts';
import { fontErrors, showFontFiles } from './site-fonts.ts';
import { findStyleUsage, reviewStyle, reviewVariables } from './style-impact.ts';
import { leaseSchema, nameOfPerson, seenSchema, showLease } from '../templates/lease-answers.ts';
import type {
	BaseView,
	StyleLibrary,
	StyleState,
	StyleTrial,
	VariableValues,
	VariableView,
} from './styles-types.ts';

/** Drafts too: whoever can style elements needs them, and so does whoever sees templates. */
export async function maySeeStyles({ root, config }: Project, access: Access): Promise<boolean> {
	if (canSection(access, 'templates', 'view')) return true;
	const collections = await listCollections(root);
	return collections.some(({ handle }) =>
		config.sites.some(({ locale }) => can(access, 'design', handle, locale)),
	);
}

const text = z.string().trim().min(1).max(1000);
/** Stops at anything that is not a style, so nothing is lost without a word. */
const stylesSchema = z.record(z.string().max(100), z.unknown());
const title = z.string().trim().min(1, 'Give it a name').max(100);
const dataSchemas = {
	classes: z.strictObject({ title, styles: stylesSchema }),
	components: z.strictObject({ styles: stylesSchema }),
	variables: z.strictObject({
		title: title.optional(),
		group: variableGroupSchema.optional(),
		value: text.optional(),
		dark: text.optional(),
		font: fontValueSchema.optional(),
	}),
};
const publishSchema = z.strictObject({ seen: z.string() });

/** Only what the CMS knows gets into a file. */
function clean(root: string, kind: StyleKind, handle: string, sent: object): EntryData {
	const data = sent as EntryData;
	if (kind === 'classes') return { ...data, styles: classStyles(data) };
	if (kind === 'components') return { styles: stylesOf(data.styles) };
	const { value, dark, font } = data;
	const values = font
		? { font }
		: { ...(value !== undefined && { value, ...(dark !== undefined && { dark }) }) };
	return themeOf(root).variables.has(handle)
		? (values as EntryData)
		: ({ title: data.title, group: data.group, ...values } as EntryData);
}

const stateOf = (
	kind: StyleKind,
	handle: string,
	versions: Versions | undefined,
): StyleState & { data: EntryData | undefined } => {
	const data = (versions?.draft ?? versions?.live)?.data;
	return {
		handle,
		title: titleOfStyle(handle, kind === 'components' ? undefined : data),
		state: versions?.state,
		seen: {
			...(versions?.live && { live: versions.live.version }),
			...(versions?.draft && { draft: versions.draft.version }),
		},
		data,
	};
};

async function readLibrary({ root }: Project, access: Access): Promise<StyleLibrary> {
	const mayManage = canSection(access, 'templates', 'manage');
	const classes = [...(await listStyles(root, 'classes', readYaml))]
		.map(([handle, versions]) => {
			const { data, ...state } = stateOf('classes', handle, versions);
			const live = versions.live && classStyles(versions.live.data);
			return { ...state, styles: classStyles(data), live };
		})
		.sort((a, b) => a.title.localeCompare(b.title, 'en'));

	const files = await listStyles(root, 'components', readYaml);
	const components = Object.entries(componentsOf(root));
	const bases = components.flatMap(([handle, { label, styles }]): [string, BaseView][] => {
		if (Object.keys(styles).length === 0) return [];
		const versions = files.get(handle);
		const { data, ...state } = stateOf('components', handle, versions);
		const live = versions?.live && baseStyles(versions.live.data);
		return [[handle, { ...state, title: label, styles: baseStyles(data), live }]];
	});

	const { variables: developer, policies } = themeOf(root);
	const own = await listStyles(root, 'variables', readYaml);
	const variables = [...new Set([...developer.keys(), ...own.keys()])].flatMap(
		(handle): VariableView[] => {
			const versions = own.get(handle);
			const base = developer.get(handle);
			const { data, ...state } = stateOf('variables', handle, versions);
			const now = variableFrom(base, data, handle);
			if (!now) return [];
			const values = ({ value, dark, font }: VariableValues) => ({ value, dark, font });
			const live = versions?.live || base ? variableFrom(base, versions?.live?.data, handle) : base;
			return [
				{
					...state,
					...now,
					live: live && values(live),
					developer: base && values(base),
					isChanged: base !== undefined && hasValue(data),
				},
			];
		},
	);
	const fontFiles = await showFontFiles(
		root,
		[...own.values()].flatMap(({ live, draft }) => [live?.data, draft?.data]),
	);
	return {
		classes,
		bases: Object.fromEntries(bases),
		variables,
		policies,
		mayManage,
		files: fontFiles,
		seesLibrary: canSection(access, 'assets', 'view'),
	};
}

/**
 * `GET styles/samples`: pages to see the variables on, in all languages of the person. Their ids are
 * like `pages/about.en`. The home page goes first.
 */
async function findSamples(
	project: Project,
	access: Access,
	query: URLSearchParams,
): Promise<SampleChoices> {
	const homes = new Set(
		(await listLiveEntries(project)).flatMap(({ entry: { collection, key, locale, data } }) =>
			data.slug === HOME ? [`${collection}/${key}.${locale}`] : [],
		),
	);
	const { sites } = project.config;
	const all: SetSample[] = [];
	for (const { locale } of sites) {
		for (const { id, title, isLive } of await listSamples(project, access, locale)) {
			const label = sites.length > 1 ? `${title} · ${locale.toUpperCase()}` : title;
			all.push({ id: `${id}.${locale}`, title: label, isLive });
		}
	}
	const rank = ({ id, isLive }: SetSample) => (homes.has(id) ? 0 : isLive ? 1 : 2);
	all.sort((a, b) => rank(a) - rank(b));
	return chooseSamples(all, query.get('search') ?? '');
}

/** Answers `/admin/api/styles…`. The session is already checked, the rights are not. */
export async function handleStylesApi({
	project,
	access,
	auth: people,
	userId,
	request,
	path,
	query,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
	auth: Pick<People, 'account'>;
}): Promise<Response> {
	if (!(await maySeeStyles(project, access))) return notFound();
	const { root } = project;
	const { method } = request;
	const mayManage = canSection(access, 'templates', 'manage');
	const [, kind, handle, action, ...rest] = path.split('/');
	const library = async () => json(await readLibrary(project, access));
	if (rest.length > 0) return notFound();
	if (kind === undefined) return method === 'GET' ? library() : notFound();
	if (kind === 'samples' && handle === undefined && method === 'GET') {
		return json(await findSamples(project, access, query));
	}
	if (kind === 'drafts') {
		const isReview = handle === undefined && method === 'GET';
		const isPublish = handle === 'publish' && action === undefined && method === 'POST';
		if (!isReview && !isPublish) return notFound();
		if (!mayManage) return forbidden();
		try {
			if (isReview) {
				return json(await reviewVariables(project, access, userId, nameOfPerson(people)));
			}
			const body = await readBody(request, publishSchema);
			if (body.response) return body.response;
			await publishVariables(project, access, userId, body.data.seen);
			return await library();
		} catch (error) {
			return globalsError(error);
		}
	}
	if (!isStyleKind(kind) || handle === undefined) return notFound();

	const name = `${kind}/${handle}`;
	const schema = dataSchemas[kind];
	/** Undefined when the answer is ready. */
	const read = async (): Promise<{ data: EntryData } | { response: Response }> => {
		const body = await readBody<object>(request, schema);
		if (body.response) return { response: body.response };
		return { data: clean(root, kind, handle, body.data!) };
	};
	try {
		if (action === undefined && method === 'POST') {
			if (!mayManage) return forbidden();
			const sent = await read();
			if ('response' in sent) return sent.response;
			await createStyle(project, kind, handle, sent.data);
			return json(await readLibrary(project, access), { status: 201 });
		}
		if (!(await hasStyle(root, kind, handle))) return notFound();
		if (action === 'usage' && method === 'GET') {
			const { usage } = await findStyleUsage(project, access, kind, handle);
			const seesLayouts = canSection(access, 'templates', 'view');
			return json({ ...usage, ...(!seesLayouts && { templates: [], sections: [] }) });
		}
		if (!mayManage) {
			return ['review', 'lease', 'preview', 'draft', 'publish', undefined].includes(action)
				? forbidden()
				: notFound();
		}
		if (action === 'lease' && method === 'POST') {
			const body = await readBody(request, leaseSchema);
			if (body.response) return body.response;
			const { action, to } = body.data;
			if (action === 'take' && !access.admin) return forbidden();
			const lease = useLease(root, STYLES, name, userId, action, to);
			return json(showLease(lease, access, people, userId));
		}
		if (action === 'review' && method === 'POST') {
			const sent = await read();
			if ('response' in sent) return sent.response;
			return json(await reviewStyle(project, access, kind, handle, sent.data));
		}
		requireEditor(root, STYLES, name, userId);
		if (action === 'preview' && method === 'POST') {
			const sent = await read();
			if ('response' in sent) return sent.response;
			// What it has now can stay, whatever the policy says.
			const now = await loadStyle(root, kind, handle);
			const known = [now?.live?.data, now?.draft?.data];
			requireDefinition(root, kind, handle, sent.data, known);
			requireNoErrors(await fontErrors(root, sent.data));
			keepTrial(project, userId, name, sent.data);
			const files = await showFontFiles(root, [sent.data]);
			return json({ kept: true, files } satisfies StyleTrial);
		}
		if (action === 'preview' && method === 'DELETE') {
			keepTrial(project, userId, name, undefined);
			return json({ kept: false, files: {} } satisfies StyleTrial);
		}
		if (action === undefined && method === 'PUT') {
			const body = await readBody(request, z.strictObject({ data: schema, seen: seenSchema }));
			if (body.response) return body.response;
			const { data, seen } = body.data;
			await saveStyle(project, kind, handle, clean(root, kind, handle, data), seen as SeenVersions);
			keepTrial(project, userId, name, undefined);
			return await library();
		}
		if (action === 'publish' && method === 'POST') {
			const body = await readBody(request, publishSchema);
			if (body.response) return body.response;
			await publishStyle(project, access, kind, handle, body.data.seen);
			return await library();
		}
		if ((action === 'draft' || action === undefined) && method === 'DELETE') {
			const body = await readBody(request, z.strictObject({ seen: seenSchema }));
			if (body.response) return body.response;
			const seen = body.data.seen as SeenVersions;
			if (action === 'draft') await discardStyle(project, kind, handle, seen);
			else await deleteStyle(project, access, kind, handle, seen);
			keepTrial(project, userId, name, undefined);
			return await library();
		}
		return notFound();
	} catch (error) {
		if (error instanceof SetConflictError) {
			return apiError(409, 'conflict', 'The style changed after you opened it', {
				current: await readLibrary(project, access),
			});
		}
		if (error instanceof NotEditorError) {
			return apiError(409, 'not-editor', 'Someone else edits this style now');
		}
		return globalsError(error);
	}
}
