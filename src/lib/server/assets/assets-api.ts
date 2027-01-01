import type { ApiContext } from '../api-context.ts';
import { findDuplicates } from './asset-images-api.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { assetIdPattern, assetTypes, isImage, lacksAlt } from '../../asset-types.ts';
import { canSection } from '../access/access.ts';
import {
	ContainerChangedError,
	createContainer,
	editContainerSchema,
	newContainerSchema,
	readContainer,
	saveContainer,
	type ContainerSettings,
} from './container-changes.ts';
import { disksOf } from './disks.ts';
import {
	ContainerGoneError,
	createFolder,
	listContainers,
	openVariant,
	readLibrary,
	uploadAsset,
} from './assets.ts';
import { folderNameSchema, type Asset, type Container } from './asset-schemas.ts';
import { handleAssetDetailsApi, handleFolderApi, moveFiles } from './asset-details-api.ts';
import { handleAssetApi, handleDeletedAssetsApi } from './asset-uses-api.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { DamagedFileError, hashPattern, isPreset } from './images.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import type { AssetList } from './assets-types.ts';
import { toRow, uploadError } from './asset-answers.ts';

const sorts = {
	newest: (a, b) => b.created.localeCompare(a.created),
	oldest: (a, b) => a.created.localeCompare(b.created),
	name: (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }),
	largest: (a, b) => b.size - a.size,
} satisfies Record<string, (a: Asset, b: Asset) => number>;
export type AssetSort = keyof typeof sorts;

const filterSchema = z.object({
	container: z.string().default(''),
	folder: z.string().default(''),
	search: z.string().default(''),
	/** One format or several: `jpeg,png`. */
	type: z
		.string()
		.default('')
		.transform((names) => names.split(',').filter((name) => Object.hasOwn(assetTypes, name))),
	/** `alt`: only pictures without alt in the origin locale. */
	missing: z.string().default(''),
	sort: z.enum(Object.keys(sorts) as [AssetSort]).catch('newest'),
	file: z.string().default(''),
	page: z.coerce.number().int().min(1).catch(1),
	size: z.coerce.number().int().min(1).max(100).catch(24),
});
const folderSchema = z.strictObject({ parent: z.string(), name: folderNameSchema });

/** `assets/<container>/files` and `…/files/<id>`: the only requests with a large body. */
export const isUpload = (method: string, path: string) =>
	(method === 'POST' && /^assets\/[^/]+\/files$/.test(path)) ||
	(method === 'PUT' && /^assets\/[^/]+\/files\/[^/]+$/.test(path));

export async function handleAssetsApi({
	project,
	access,
	auth: people,
	userId,
	request,
	path,
	query,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
	auth: People;
}): Promise<Response> {
	const { root, config } = project;
	const locales = config.sites.map(({ locale }) => locale);
	if (!canSection(access, 'assets', 'view')) return notFound();
	const mayManage = canSection(access, 'assets', 'manage');
	const [, name, action, variant, step, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();

	if (name === 'previews' && request.method === 'GET' && step === undefined) {
		return preview(root, action ?? '', variant ?? '');
	}
	// The container of this name has `files` or `folders` there.
	if (name === 'deleted' && (action === undefined || assetIdPattern.test(action))) {
		return step === undefined
			? handleDeletedAssetsApi(project, access, people, request, action, variant)
			: notFound();
	}
	const containers = await listContainers(root);
	if (name === undefined && request.method === 'GET') {
		return list(root, containers, locales, mayManage, query);
	}
	if (action === undefined && (name === undefined || containers.some((c) => c.handle === name))) {
		return mayManage ? handleContainerApi(root, name, request) : forbidden();
	}
	const container = containers.find(({ handle }) => handle === name);
	if (container && action === 'files' && (step === 'description' || step === 'rename')) {
		const target = { root, container: container.handle, id: variant ?? '', action: step } as const;
		return handleAssetDetailsApi(target, locales, mayManage, people, request);
	}
	if (container && action === 'files' && variant !== undefined) {
		return handleAssetApi(root, access, people, userId, request, container, variant, step, query);
	}
	if (!container || variant !== undefined) return notFound();
	if (action === 'duplicates' && request.method === 'GET') {
		return findDuplicates(root, access, container, query.get('folder') ?? '');
	}
	if (action === 'folders' && (request.method === 'PUT' || request.method === 'DELETE')) {
		return mayManage ? handleFolderApi(root, container, request) : forbidden();
	}
	if (request.method !== 'POST') return notFound();
	if (action !== 'folders' && action !== 'files' && action !== 'move') return notFound();
	if (!mayManage) return forbidden();
	if (action === 'move') return moveFiles(root, container, request);
	return action === 'folders'
		? addFolder(root, container, request)
		: addFile(root, container, userId, request, query);
}

async function list(
	root: string,
	containers: Container[],
	locales: string[],
	mayManage: boolean,
	query: URLSearchParams,
): Promise<Response> {
	const filters = filterSchema.parse(Object.fromEntries(query));
	const container = filters.container
		? containers.find(({ handle }) => handle === filters.container)
		: // Mostly people come for pictures.
			(containers.find(({ types }) =>
				types.some((type) =>
					filters.type.length > 0 ? filters.type.includes(type) : isImage(type),
				),
			) ?? containers[0]);
	if (filters.container && !container) return notFound();
	const { folders, assets } = container
		? await readLibrary(root, container)
		: { folders: [], assets: [] };
	if (filters.folder && !folders.includes(filters.folder)) return notFound();

	const withoutAlt = new Set(assets.filter((asset) => lacksAlt(asset, locales[0]!)));
	const search = filters.search.trim().normalize('NFC').toLowerCase();
	const matches = ({ name, title, alt }: Asset) =>
		[name, ...Object.values(title ?? {}), ...Object.values(alt ?? {})].some((text) =>
			text.normalize('NFC').toLowerCase().includes(search),
		);
	const found = assets
		.filter(
			(asset) =>
				(!filters.folder || `${asset.folder}/`.startsWith(`${filters.folder}/`)) &&
				(filters.type.length === 0 || filters.type.includes(asset.type)) &&
				(filters.missing !== 'alt' || withoutAlt.has(asset)) &&
				matches(asset),
		)
		.sort((a, b) => sorts[filters.sort](a, b) || a.id.localeCompare(b.id));
	const pages = Math.max(1, Math.ceil(found.length / filters.size));
	const page = Math.min(filters.page, pages);
	const selected = assets.find(({ id }) => id === filters.file);
	return json({
		containers,
		container,
		folders,
		rows: found.slice((page - 1) * filters.size, page * filters.size).map(toRow),
		selected: selected && toRow(selected),
		total: found.length,
		all: assets.length,
		missingAlt: withoutAlt.size,
		locales,
		page,
		pages,
		mayManage,
		disks: mayManage
			? [...disksOf(root).values()].map(({ handle, title, driver }) => ({ handle, title, driver }))
			: [],
	} satisfies AssetList);
}

/** `POST assets`, `GET` and `PUT assets/<container>`. The person may change the library. */
async function handleContainerApi(root: string, name: string | undefined, request: Request) {
	const { method } = request;
	try {
		if (name === undefined) {
			if (method !== 'POST') return notFound();
			const body = await readBody(request, newContainerSchema);
			if (body.response) return body.response;
			await createContainer(root, body.data);
			return json({ handle: body.data.handle }, { status: 201 });
		}
		if (method === 'GET') {
			return json((await readContainer(root, name)) satisfies ContainerSettings);
		}
		if (method !== 'PUT') return notFound();
		const body = await readBody(request, editContainerSchema);
		if (body.response) return body.response;
		await saveContainer(root, name, body.data);
		return json({ handle: body.data.handle });
	} catch (error) {
		if (error instanceof ContainerGoneError) return notFound();
		if (error instanceof ContainerChangedError) {
			return apiError(409, 'changed', 'Someone else changed this container. Open it again.');
		}
		if (error instanceof InvalidFieldsError) {
			return apiError(422, 'invalid', 'Check the highlighted fields', { errors: error.errors });
		}
		return diskError(error);
	}
}

/** Addressed by look: the same address always shows the same picture. */
async function preview(root: string, look: string, variant: string): Promise<Response> {
	if (!hashPattern.test(look) || !isPreset(variant)) return notFound();
	let image: Buffer<ArrayBuffer> | undefined;
	try {
		image = await openVariant(root, look, variant);
	} catch (error) {
		if (!(error instanceof DamagedFileError)) return diskError(error);
	}
	if (!image) return notFound();
	return new Response(image, {
		headers: {
			'content-type': 'image/webp',
			'x-content-type-options': 'nosniff',
			'cache-control': 'private, max-age=86400',
		},
	});
}

async function addFolder(root: string, container: Container, request: Request) {
	const body = await readBody(request, folderSchema);
	if (body.response) return body.response;
	const { parent, name } = body.data;
	try {
		const result = await createFolder(root, container, parent, name);
		if ('folder' in result) return json(result, { status: 201 });
		if (result.problem === 'no-parent') return notFound();
		const message = 'This name is already used here';
		return apiError(422, 'invalid', message, { errors: [{ handle: 'name', message }] });
	} catch (error) {
		return diskError(error);
	}
}

async function addFile(
	root: string,
	container: Container,
	author: string,
	request: Request,
	query: URLSearchParams,
): Promise<Response> {
	try {
		const result = await uploadAsset(root, {
			container,
			folder: query.get('folder') ?? '',
			name: query.get('name') ?? '',
			copy: query.get('copy') === '1',
			author,
			body: request.body,
		});
		if ('asset' in result) return json(toRow(result.asset), { status: 201 });
		if ('problem' in result) return apiError(404, 'no-folder', 'This folder no longer exists');
		return apiError(409, 'duplicate', 'The library already has this file', {
			existing: toRow(result.existing),
		});
	} catch (error) {
		return uploadError(error, container.types, request);
	}
}
