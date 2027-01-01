import { z } from 'zod';
import { assetIdPattern, assetTypeNames } from '../../asset-types.ts';
import { editSchema, hashPattern } from './images.ts';

/** No dots, so a folder is never taken for a file, and no separators. */
export const folderNameSchema = z
	.string()
	.trim()
	.normalize('NFC')
	.min(1, 'Folder name is required')
	.max(60, 'Folder name is too long')
	.regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u, 'Use letters, digits, spaces, - and _');

/** A folder on a disk, such as `images/press`. */
export const rootSchema = z
	.string()
	.transform((path) => path.trim().replace(/^\/+|\/+$/g, ''))
	.pipe(
		z
			.string()
			.min(1, 'Root folder is required')
			.max(200, 'The path is too long')
			.refine(
				(path) => path.split('/').every((name) => folderNameSchema.safeParse(name).data === name),
				'Use folder names with letters, digits, spaces, - and _, divided by /',
			),
	);

export const containerSchema = z.strictObject({
	title: z.string().min(1),
	types: z.array(z.enum(assetTypeNames)).min(1),
	/** The largest file, in megabytes. */
	maxSize: z.number().positive(),
	/** Handle of a disk of `snaga.config.ts`. The folder `assets` of the site when missing. */
	disk: z.string().optional(),
	/** The folder on the disk. The same as the handle when missing. */
	root: rootSchema.optional(),
	/** What the site gets from new pictures. WebP when missing. */
	format: z.enum(['webp', 'avif']).optional(),
});

/** Where files of one kind are kept: `assets/<handle>.yaml`, and a folder on a disk. */
export type Container = z.infer<typeof containerSchema> & {
	handle: string;
	disk: string;
	root: string;
};

const weightSchema = z.number().int().min(1).max(1000);

const fontSchema = z.strictObject({
	family: z.string().optional(),
	minWeight: weightSchema,
	maxWeight: weightSchema,
	style: z.enum(['normal', 'italic']),
});

/** Lies next to the file as `<name>.yaml`. The id stays when the file is renamed or moved. */
export const assetSchema = z.strictObject({
	id: z.string().regex(assetIdPattern),
	type: z.enum(assetTypeNames),
	size: z.number().int().nonnegative(),
	hash: z.string().regex(hashPattern),
	width: z.number().int().positive().optional(),
	height: z.number().int().positive().optional(),
	/** What was done to the picture. The file itself stays the original. */
	edit: editSchema.optional(),
	/** The last change of the contents or of the edit. */
	changed: z.iso.datetime().optional(),
	changedBy: z.string().optional(),
	/** Texts by locale. An empty one takes the text of the origin locale. */
	title: z.record(z.string(), z.string()).optional(),
	description: z.record(z.string(), z.string()).optional(),
	/** What the picture shows. */
	alt: z.record(z.string(), z.string()).optional(),
	/** Read from a font file. */
	font: fontSchema.optional(),
	created: z.iso.datetime(),
	author: z.string().optional(),
});

export type Asset = z.infer<typeof assetSchema> & {
	container: string;
	/** Path inside the container, `''` for its top. */
	folder: string;
	name: string;
};
