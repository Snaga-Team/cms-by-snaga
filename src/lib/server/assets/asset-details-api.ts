import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { assetIdPattern } from '../../asset-types.ts';
import { AssetNotFoundError } from './asset-changes.ts';
import {
	deleteFolder,
	HalfMovedError,
	moveAssets,
	readDescription,
	renameAsset,
	renameFolder,
	saveDescription,
	type FolderProblem,
} from './asset-details.ts';
import { toRow } from './asset-answers.ts';
import { cleanBase } from './assets.ts';
import { folderNameSchema, type Container } from './asset-schemas.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import { errorLog } from '../log.ts';
import type { AssetDescription } from './asset-details-types.ts';

const logError = errorLog('Assets');

const texts = (longest: number) =>
	z.record(z.string(), z.string().trim().max(longest, `Use up to ${longest} characters`));
const descriptionSchema = z.strictObject({
	seen: z.string(),
	changes: z.strictObject({
		title: texts(200).optional(),
		description: texts(2000).optional(),
		alt: texts(500).optional(),
	}),
});
const renameSchema = z.strictObject({
	/** Without the extension. */
	name: z
		.string()
		.trim()
		.normalize('NFC')
		.min(1, 'Name is required')
		.max(60, 'Name is too long')
		.refine(
			(name) => cleanBase(name) === name,
			'Do not use / \\ : * ? " < > | or a dot at the ends',
		),
	/** The whole name that the person saw. */
	was: z.string(),
});
const moveSchema = z.strictObject({
	files: z
		.array(z.strictObject({ id: z.string().regex(assetIdPattern), folder: z.string() }))
		.min(1)
		.max(1000),
	folder: z.string(),
});
const renameFolderSchema = z.strictObject({ folder: z.string().min(1), name: folderNameSchema });
const deleteFolderSchema = z.strictObject({ folder: z.string().min(1) });

const changed = () =>
	apiError(
		409,
		'changed',
		'Someone moved, renamed or deleted this meanwhile. Nothing was changed.',
	);

interface Target {
	root: string;
	container: string;
	id: string;
	action: 'description' | 'rename';
}

/** `assets/<container>/files/<id>/description` and `…/rename`. The person may see the library. */
export async function handleAssetDetailsApi(
	{ root, container, id, action }: Target,
	locales: string[],
	mayManage: boolean,
	people: People,
	request: Request,
): Promise<Response> {
	const { method } = request;
	const view = ({ data, version }: Awaited<ReturnType<typeof readDescription>>) =>
		({
			title: data.title ?? {},
			description: data.description ?? {},
			alt: data.alt ?? {},
			by: data.author && people.account(data.author)?.name,
			seen: version,
		}) satisfies AssetDescription;
	try {
		if (action === 'description' && method === 'GET') {
			return json(view(await readDescription(root, container, id)));
		}
		if (method !== (action === 'rename' ? 'POST' : 'PUT')) return notFound();
		if (!mayManage) return forbidden();
		if (action === 'rename') {
			const body = await readBody(request, renameSchema);
			if (body.response) return body.response;
			const result = await renameAsset(root, container, id, body.data.name, body.data.was);
			return 'asset' in result ? json(toRow(result.asset)) : changed();
		}
		const body = await readBody(request, descriptionSchema);
		if (body.response) return body.response;
		const { changes, seen } = body.data;
		const unknown = Object.values(changes)
			.flatMap(Object.keys)
			.find((locale) => !locales.includes(locale));
		if (unknown) return apiError(422, 'invalid', 'The site has no such locale');
		const result = await saveDescription(root, container, id, changes, seen);
		if ('saved' in result) return json(view(result.saved));
		return apiError(409, 'changed', 'Someone else changed this description', {
			current: view(result.conflict),
		});
	} catch (error) {
		return error instanceof AssetNotFoundError ? notFound() : diskError(error);
	}
}

/** `assets/<container>/move`. The person may change the library. */
export async function moveFiles(root: string, container: Container, request: Request) {
	const body = await readBody(request, moveSchema);
	if (body.response) return body.response;
	try {
		const result = await moveAssets(root, container, body.data.files, body.data.folder);
		if ('moved' in result) return json({ moved: result.moved.map(toRow) });
		return result.problem === 'changed'
			? changed()
			: apiError(404, 'no-folder', 'This folder no longer exists');
	} catch (error) {
		if (!(error instanceof HalfMovedError)) return diskError(error);
		logError(error);
		return apiError(500, 'half-moved', 'Only some files were moved. Look at both folders.');
	}
}

const folderProblems: Record<Exclude<FolderProblem, 'no-folder' | 'taken'>, string> = {
	'in-blueprint':
		'A field in a blueprint takes files from this folder. Change the blueprint first.',
	'not-empty': 'The folder is not empty. Move or delete everything in it first.',
};

/** PUT and DELETE of `assets/<container>/folders`. The person may change the library. */
export async function handleFolderApi(root: string, container: Container, request: Request) {
	try {
		let result: { problem: FolderProblem } | object;
		if (request.method === 'PUT') {
			const body = await readBody(request, renameFolderSchema);
			if (body.response) return body.response;
			result = await renameFolder(root, container, body.data.folder, body.data.name);
		} else {
			const body = await readBody(request, deleteFolderSchema);
			if (body.response) return body.response;
			result = await deleteFolder(root, container, body.data.folder);
		}
		if (!('problem' in result)) return json(result);
		if (result.problem === 'no-folder') return notFound();
		if (result.problem === 'taken') {
			const message = 'This name is already used here';
			return apiError(422, 'invalid', message, { errors: [{ handle: 'name', message }] });
		}
		return apiError(409, result.problem, folderProblems[result.problem]);
	} catch (error) {
		return diskError(error);
	}
}
