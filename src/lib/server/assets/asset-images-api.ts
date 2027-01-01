import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { plainEdit } from '../../image-edit.ts';
import { canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import {
	checkEdit,
	copyAsset,
	editImage,
	restoreVersion,
	type AssetGuard,
} from './asset-changes.ts';
import { changeError, review } from './asset-answers.ts';
import { listVersions } from './asset-versions.ts';
import { toRow, uploadError } from './asset-answers.ts';
import { readLibrary, requireOriginal } from './assets.ts';
import type { Asset, Container } from './asset-schemas.ts';
import { editSchema, lookOf, renderEdit } from './images.ts';
import { forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import type { DuplicateRow, VersionRow } from './asset-images-types.ts';

/** Null is the original without any changes. */
const edit = editSchema.nullable();
const copySchema = z.strictObject({ edit });
const applySchema = z.strictObject({ edit, seen: z.string() });
const restoreSchema = z.strictObject({ version: z.string(), seen: z.string() });

const actions: Record<string, string> = {
	versions: 'GET',
	render: 'POST',
	copy: 'POST',
	edit: 'PUT',
	restore: 'POST',
};
export const isImageAction = (method: string, action: string | undefined): action is string =>
	action !== undefined && Object.hasOwn(actions, action) && actions[action] === method;

/** `assets/<container>/files/<id>/<action>` for the actions above. */
export async function handleAssetImageApi(
	root: string,
	access: Access,
	people: People,
	userId: string,
	request: Request,
	asset: Asset,
	action: string,
	guardFor: (seen: string) => AssetGuard,
): Promise<Response> {
	const { container, id } = asset;
	if (action === 'versions') return showVersions(root, people, asset);
	if (!canSection(access, 'assets', 'manage')) return forbidden();
	try {
		if (action === 'render') {
			const body = await readBody(request, copySchema);
			return (
				body.response ?? (await render(root, asset, body.data.edit ?? undefined, request.signal))
			);
		}
		if (action === 'copy') {
			const body = await readBody(request, copySchema);
			if (body.response) return body.response;
			const copy = await copyAsset(root, container, id, body.data.edit ?? undefined, userId);
			return json(toRow(copy), { status: 201 });
		}
		if (action === 'edit') {
			const body = await readBody(request, applySchema);
			if (body.response) return body.response;
			const guard = guardFor(body.data.seen);
			// Also before the work: a large picture takes seconds.
			await guard(asset);
			const wanted = body.data.edit ?? undefined;
			return json(toRow(await editImage(root, container, id, wanted, userId, guard)));
		}
		const body = await readBody(request, restoreSchema);
		if (body.response) return body.response;
		const guard = guardFor(body.data.seen);
		await guard(asset);
		const { version } = body.data;
		return json(toRow(await restoreVersion(root, container, id, version, userId, guard)));
	} catch (error) {
		return changeError(error) ?? uploadError(error, [asset.type], request);
	}
}

/** The picture as the site would get it, to look at it and to know its size. */
async function render(
	root: string,
	asset: Asset,
	wanted: z.infer<typeof edit> | undefined,
	signal: AbortSignal,
): Promise<Response> {
	const checked =
		checkEdit(asset, wanted ?? undefined) ??
		plainEdit({ width: asset.width!, height: asset.height! });
	const image = await renderEdit(await requireOriginal(root, asset), checked, signal);
	return new Response(image ?? null, {
		// Nobody reads the answer to a request that was given up.
		status: image ? 200 : 499,
		headers: {
			'content-type': `image/${checked.format}`,
			'x-content-type-options': 'nosniff',
			'cache-control': 'no-store',
		},
	});
}

async function showVersions(root: string, people: People, asset: Asset): Promise<Response> {
	const nameOf = (id: string | undefined) => (id && people.account(id)?.name) ?? 'A deleted user';
	const row = toRow(asset);
	const rows: VersionRow[] = [
		{
			...row,
			version: undefined,
			made: asset.changed ?? asset.created,
			by: nameOf(asset.changed ? asset.changedBy : asset.author),
			available: true,
		},
	];
	const { versions, originals } = await listVersions(root, asset);
	for (const version of versions) {
		const { id, hash, size, width, height, edit, font, made, by } = version;
		rows.push({
			...row,
			hash,
			size,
			width,
			height,
			edit,
			font,
			look: lookOf(version),
			version: id,
			made,
			by: nameOf(by),
			available: hash === asset.hash || originals.has(hash),
		});
	}
	return json(rows);
}

/** Groups of files that look the same. A cropped copy is not a duplicate of its original. */
export async function findDuplicates(
	root: string,
	access: Access,
	container: Container,
	folder: string,
): Promise<Response> {
	const { assets, folders } = await readLibrary(root, container);
	if (folder && !folders.includes(folder)) return notFound();
	const looks = new Map<string, Asset[]>();
	for (const asset of assets) {
		if (folder && !`${asset.folder}/`.startsWith(`${folder}/`)) continue;
		const look = lookOf(asset);
		looks.set(look, [...(looks.get(look) ?? []), asset]);
	}
	const groups: DuplicateRow[][] = [];
	for (const same of looks.values()) {
		if (same.length < 2) continue;
		const rows: DuplicateRow[] = [];
		// The oldest one first: copies come later.
		for (const asset of same.sort((a, b) => a.created.localeCompare(b.created))) {
			const { references, restricted } = await review(root, access, asset);
			const uses = references.length;
			rows.push({ ...toRow(asset), uses, unused: uses === 0 && restricted !== 'hidden' });
		}
		groups.push(rows);
	}
	return json(groups.sort((a, b) => a[0]!.name.localeCompare(b[0]!.name, 'en')));
}
