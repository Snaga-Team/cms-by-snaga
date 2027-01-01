import { readFile } from 'node:fs/promises';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { assetIdPattern, assetTypes, isFont } from '../../asset-types.ts';
import { canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import {
	AssetNotFoundError,
	deleteAsset,
	eraseAsset,
	listDeletedAssets,
	replaceContents,
	restoreAsset,
	type AssetGuard,
} from './asset-changes.ts';
import { handleAssetImageApi, isImageAction } from './asset-images-api.ts';
import { toRow, uploadError } from './asset-answers.ts';
import { findAssets, listContainers, localOriginal } from './assets.ts';
import type { Asset, Container } from './asset-schemas.ts';
import { DamagedFileError, hashPattern } from './images.ts';
import { swapReference } from '../blueprints/references-in.ts';
import type { EntryData, Project } from '../content/entry-types.ts';
import { inWriteQueue } from '../storage/files.ts';
import { DoesNotFitError, findReferences, rewriteReferences, toAsset } from './references.ts';
import { diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import { collect, describeUses, requireUses } from './uses.ts';
import type { DeletedAssetList, DeletedAssetRow } from './asset-uses-types.ts';
import { changeError, review } from './asset-answers.ts';

const deleteSchema = z.strictObject({ seen: z.string() });
const reassignSchema = z.strictObject({
	seen: z.string(),
	to: z.string().regex(assetIdPattern),
});

const guardFor =
	(root: string, access: Access, seen: string): AssetGuard =>
	async (asset) =>
		requireUses(await review(root, access, asset), seen, 'file');

/** Both files stay in the library. */
function reassign(root: string, container: string, id: string, to: string, guard: AssetGuard) {
	return inWriteQueue(async () => {
		const found = await findAssets(root, new Set([id, to]));
		const asset = found.get(id);
		if (asset?.container !== container) throw new AssetNotFoundError('File not found');
		if (!found.has(to) || to === id) throw new DoesNotFitError(['Choose another file']);
		await guard(asset);
		const references = await collect(findReferences(root, toAsset(id)));
		const change = (data: EntryData) => swapReference('asset', data, id, to) as EntryData;
		await rewriteReferences(root, references, change);
		return references.length;
	});
}

/** For a sample in the admin. By hash, so a former version has an address too. */
async function showFont(root: string, asset: Asset, hash: string): Promise<Response> {
	if (!isFont(asset.type) || !hashPattern.test(hash)) return notFound();
	try {
		const path = await localOriginal(root, asset, hash);
		if (!path) return notFound();
		return new Response(await readFile(path), {
			headers: {
				'content-type': assetTypes[asset.type].mime,
				'x-content-type-options': 'nosniff',
				'cache-control': 'private, max-age=86400',
			},
		});
	} catch (error) {
		return error instanceof DamagedFileError ? notFound() : diskError(error);
	}
}

/** `assets/<container>/files/<id>…`. The person may see the library. */
export async function handleAssetApi(
	root: string,
	access: Access,
	people: People,
	userId: string,
	request: Request,
	container: Container,
	id: string,
	action: string | undefined,
	query: URLSearchParams,
): Promise<Response> {
	const { method } = request;
	const { handle } = container;
	const asset = assetIdPattern.test(id)
		? (await findAssets(root, new Set([id]))).get(id)
		: undefined;
	if (asset?.container !== handle) return notFound();
	if (action === 'uses' && method === 'GET') {
		return json(await describeUses(root, await review(root, access, asset)));
	}

	if (action === 'font' && method === 'GET') {
		return showFont(root, asset, query.get('hash') ?? '');
	}

	if (isImageAction(method, action)) {
		return handleAssetImageApi(root, access, people, userId, request, asset, action, (seen) =>
			guardFor(root, access, seen),
		);
	}

	const isChange =
		action === undefined
			? method === 'DELETE' || method === 'PUT'
			: action === 'reassign' && method === 'POST';
	if (!isChange) return notFound();
	if (!canSection(access, 'assets', 'manage')) return forbidden();
	try {
		if (method === 'DELETE') {
			const body = await readBody(request, deleteSchema);
			if (body.response) return body.response;
			await deleteAsset(root, handle, id, userId, guardFor(root, access, body.data.seen));
			return json({ deleted: true });
		}
		if (method === 'PUT') {
			const guard = guardFor(root, access, query.get('seen') ?? '');
			// Also before the file is on its way: that can take minutes.
			await guard(asset);
			return json(toRow(await replaceContents(root, container, id, request.body, userId, guard)));
		}
		const body = await readBody(request, reassignSchema);
		if (body.response) return body.response;
		const { seen, to } = body.data;
		const changed = await reassign(root, handle, id, to, guardFor(root, access, seen));
		return json({ changed });
	} catch (error) {
		return changeError(error) ?? uploadError(error, [asset.type], request);
	}
}

/** `assets/deleted…`. Restoring brings back what was live, so it needs no rights to the entries. */
export async function handleDeletedAssetsApi(
	{ root }: Project,
	access: Access,
	people: People,
	request: Request,
	id: string | undefined,
	action: string | undefined,
): Promise<Response> {
	const { method } = request;
	const mayManage = canSection(access, 'assets', 'manage');
	if (id === undefined) {
		if (method !== 'GET') return notFound();
		const titles = new Map((await listContainers(root)).map((c) => [c.handle, c.title]));
		const rows = (await listDeletedAssets(root)).map(
			({ by, deletedAt, expires, ...asset }): DeletedAssetRow => ({
				...toRow(asset),
				place: titles.get(asset.container) ?? asset.container,
				by: (by && people.account(by)?.name) ?? 'A deleted user',
				deleted: deletedAt,
				expires,
			}),
		);
		return json({ rows, mayManage } satisfies DeletedAssetList);
	}
	const isRestore = action === 'restore' && method === 'POST';
	if (!isRestore && !(action === undefined && method === 'DELETE')) return notFound();
	if (!mayManage) return forbidden();
	try {
		if (isRestore) return json(toRow(await restoreAsset(root, id)));
		await eraseAsset(root, id);
		return json({ deleted: true });
	} catch (error) {
		return changeError(error) ?? diskError(error);
	}
}
