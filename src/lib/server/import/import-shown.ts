import { listCollections } from '../storage/collections.ts';
import type { PreviewRequest } from '../visual/preview-request.ts';
import { mayPreview, prepareOf, type PreviewContext } from './import-api.ts';
import { entryOf, parseImportPreviewId, remoteImagesOf, rowOf } from './import-page.ts';

/**
 * What the site shows for a preview of an entry of an import: the entry as the import would write it.
 * Nothing is written. Undefined for everything that the person may not see, as for what does not exist.
 */
export async function importShown(
	context: PreviewContext,
	id: string,
): Promise<Pick<PreviewRequest, 'entry' | 'edits' | 'remote'> | undefined> {
	const parsed = parseImportPreviewId(id);
	if (!parsed) return undefined;
	const { project, auth } = context;
	const stored = auth.imports.get(parsed.importId);
	// As for the preview of the list: once the import has started, nothing is shown.
	if (!stored || auth.imports.run(stored.id)) return undefined;
	const collections = await listCollections(project.root);
	const own = collections.filter(({ handle }) => stored.collections.includes(handle));
	if (!mayPreview(context, own, stored)) return undefined;
	try {
		const found = rowOf((await prepareOf(context, own, stored)).parts, parsed.key);
		return (
			found && {
				entry: entryOf(stored.locale, found),
				edits: [],
				remote: remoteImagesOf(found.row),
			}
		);
	} catch {
		// A file that is gone or refused shows nothing: the import page says why.
		return undefined;
	}
}
