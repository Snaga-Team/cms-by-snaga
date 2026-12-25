import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { stylesOf } from '../../styles.ts';
import { variableGroupSchema } from '../../theme-config.ts';
import { can, canSection, type Access } from '../access/access.ts';
import { listCollections } from '../storage/collections.ts';
import { componentsOf } from '../visual/components.ts';
import type { EntryData, Project } from '../content/entry-files.ts';
import type { SeenVersions, Versions } from '../content/entry-types.ts';
import { readYaml } from '../storage/files.ts';
import { SetConflictError } from '../globals/global-changes.ts';
import { globalsError } from '../globals/globals-api.ts';
import { NotEditorError, requireEditor, useLease } from '../templates/leases.ts';
import { keepTrial } from '../visual/preview.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import {
	baseStyles,
	classStyles,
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
	requireDefinition,
	saveStyle,
} from './style-changes.ts';
import { findStyleUsage, reviewStyle } from './style-impact.ts';
import { leaseSchema, seenSchema, showLease } from '../templates/templates-api.ts';
import type {
	BaseView,
	StyleLibrary,
	StyleState,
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
	}),
};
const publishSchema = z.strictObject({ seen: z.string() });

/** Only what the CMS knows gets into a file. */
function clean(root: string, kind: StyleKind, handle: string, sent: object): EntryData {
	const data = sent as EntryData;
	if (kind === 'classes') return { ...data, styles: classStyles(data) };
	if (kind === 'components') return { styles: stylesOf(data.styles) };
	const { value, dark } = data;
	const values = { ...(value !== undefined && { value, ...(dark !== undefined && { dark }) }) };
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

async function readLibrary({ root }: Project, mayManage: boolean): Promise<StyleLibrary> {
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
			const values = ({ value, dark }: VariableValues) => ({ value, dark });
			const live = versions?.live || base ? variableFrom(base, versions?.live?.data, handle) : base;
			return [
				{
					...state,
					...now,
					live: live && values(live),
					developer: base && values(base),
					isChanged: base !== undefined && data?.value !== undefined,
				},
			];
		},
	);
	return { classes, bases: Object.fromEntries(bases), variables, policies, mayManage };
}

/** Answers `/admin/api/styles…`. The session is already checked, the rights are not. */
export async function handleStylesApi({
	project,
	access,
	auth: people,
	userId,
	request,
	path,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path'> & {
	auth: Pick<People, 'account'>;
}): Promise<Response> {
	if (!(await maySeeStyles(project, access))) return notFound();
	const { root } = project;
	const { method } = request;
	const mayManage = canSection(access, 'templates', 'manage');
	const [, kind, handle, action, ...rest] = path.split('/');
	const library = async () => json(await readLibrary(project, mayManage));
	if (rest.length > 0) return notFound();
	if (kind === undefined) return method === 'GET' ? library() : notFound();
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
			return json(await readLibrary(project, mayManage), { status: 201 });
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
			keepTrial(project, userId, name, sent.data);
			return json({ kept: true });
		}
		if (action === 'preview' && method === 'DELETE') {
			keepTrial(project, userId, name, undefined);
			return json({ kept: false });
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
				current: await readLibrary(project, mayManage),
			});
		}
		if (error instanceof NotEditorError) {
			return apiError(409, 'not-editor', 'Someone else edits this style now');
		}
		return globalsError(error);
	}
}
