import { randomBytes } from 'node:crypto';
import { stringify } from 'yaml';
import { z } from 'zod';
import { assetIdPattern } from '../../asset-types.ts';
import { openStore, versionsFolder } from './assets.ts';
import { assetSchema, type Asset } from './asset-schemas.ts';
import type { Disk } from './disks.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Assets');

/**
 * What a file was before: `.versions/<id>/<version>.yaml` on its disk. Next to them are former originals,
 * named by hash. A change of the crop needs none: it has the same original.
 */
const versionSchema = assetSchema
	.pick({ hash: true, size: true, width: true, height: true, edit: true, font: true })
	.extend({
		/** When it became the current one, and who made it. */
		made: z.iso.datetime(),
		by: z.string().optional(),
		/** When another one took its place. */
		until: z.iso.datetime(),
	});
type AssetVersion = z.infer<typeof versionSchema> & { id: string };

const hashName = /^[0-9a-f]{64}$/;

/** The last one first. `originals` are the hashes of those that are kept next to the notes. */
export async function readVersions(
	disk: Disk,
	id: string,
): Promise<{ versions: AssetVersion[]; originals: Set<string> }> {
	const folder = versionsFolder(id);
	const { files } = await disk.list(folder);
	const versions: AssetVersion[] = [];
	for (const [name, stamp] of files) {
		const version = /^([0-9a-f]{12})\.yaml$/.exec(name)?.[1];
		if (!version) continue;
		try {
			const data = await disk.describe(`${folder}/${name}`, stamp, versionSchema);
			if (data) versions.push({ ...data, id: version });
		} catch (error) {
			// One broken note must not hide the others.
			logError(error);
		}
	}
	return {
		versions: versions.sort((a, b) => b.until.localeCompare(a.until)),
		originals: new Set([...files.keys()].filter((name) => hashName.test(name))),
	};
}
export async function listVersions(root: string, asset: Asset) {
	return readVersions((await openStore(root, asset.container)).disk, asset.id);
}

/** Remembers the file as it is. The answer takes that back, when the change did not happen. */
export async function keepVersion(
	root: string,
	asset: Asset,
	withOriginal: boolean,
): Promise<() => Promise<void>> {
	const { disk, at } = await openStore(root, asset.container);
	const folder = versionsFolder(asset.id);
	const { hash, size, width, height, edit, font } = asset;
	if (withOriginal && !(await disk.names(folder)).includes(hash)) {
		await disk.copy(at(asset.folder, asset.name), `${folder}/${hash}`);
	}
	const note = `${folder}/${randomBytes(6).toString('hex')}.yaml`;
	const version: Omit<AssetVersion, 'id'> = {
		hash,
		size,
		width,
		height,
		edit,
		font,
		made: asset.changed ?? asset.created,
		by: asset.changed ? asset.changedBy : asset.author,
		until: new Date().toISOString(),
	};
	await disk.write(note, stringify(version));
	return () => disk.remove(note);
}

/** When the file is gone for good. */
export async function eraseVersions(disk: Disk, id: string): Promise<void> {
	if (assetIdPattern.test(id)) await disk.removeAll(versionsFolder(id));
}
