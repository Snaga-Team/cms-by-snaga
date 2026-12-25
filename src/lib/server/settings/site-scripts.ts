import { join } from 'node:path';
import { stringify } from 'yaml';
import { z } from 'zod';
import { entryId } from '../../relations.ts';
import {
	scriptPlaces,
	scriptsSchema,
	type CustomScript,
	type Integration,
	type Provider,
	type SiteScript,
	type SiteScripts,
} from '../../scripts.ts';
import { findLiveEntries } from '../content/live-entries.ts';
import { type Project } from '../content/entry-files.ts';
import { readYaml, readYamlCached } from '../storage/files.ts';
import { hasNoScripts } from '../visual/preview-request.ts';
import { readSettings } from './project-settings.ts';
import { addressHere, siteHere } from './request-site.ts';
import { isIndexingLocked } from '../seo/site-index.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Scripts');

const fileSchema = z.strictObject({ scripts: scriptsSchema });

/** Apart from the other settings: who may not see the code must not find it in Git either. */
export const SCRIPTS_FILE = 'settings/scripts.yaml';
export const scriptsPath = (root: string) => join(root, SCRIPTS_FILE);

export async function readScripts(
	root: string,
	read: typeof readYaml = readYaml,
): Promise<{ scripts: CustomScript[]; version: string | undefined }> {
	const file = await read(scriptsPath(root), fileSchema);
	return { scripts: file?.data.scripts ?? [], version: file?.version };
}
export const serializeScripts = (scripts: CustomScript[]) =>
	stringify({ scripts }, { lineWidth: 0 });

/** A copy that is closed to search engines is no place to count visitors, and neither is `pnpm dev`. */
const isDev = import.meta.env.DEV && import.meta.env.MODE !== 'test';
export const environmentNow = (): 'production' | 'staging' =>
	isDev || isIndexingLocked() ? 'staging' : 'production';

/** The snippets of Google. Their ids are checked, see `integrationSchema`. */
const snippets: Record<Provider, (id: string) => string> = {
	google_analytics: (
		id,
	) => `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${id}');
</script>`,
	google_tag_manager: (id) => `<script>
window.dataLayer = window.dataLayer || [];
dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
</script>
<script async src="https://www.googletagmanager.com/gtm.js?id=${id}"></script>`,
};
const toItem = ({ provider, id, consent }: Integration): SiteScript => ({
	key: id,
	place: 'head',
	consent,
	code: snippets[provider](id),
});

async function chooseScripts(project: Project, pathname: string): Promise<SiteScript[]> {
	const { root, config } = project;
	const { locale } = siteHere(config, pathname);
	const environment = environmentNow();
	const [{ data }, { scripts }] = await Promise.all([
		readSettings(root, readYamlCached),
		readScripts(root, readYamlCached),
	]);
	const integrations = (environment === 'production' ? (data.integrations ?? []) : [])
		.filter(({ enabled, site }) => enabled && site === locale)
		.map(toItem);
	const near = scripts.filter(
		(script) =>
			script.enabled &&
			(script.environment === 'all' || script.environment === environment) &&
			(script.sites === 'all' || script.sites.includes(locale)),
	);
	// Finding the entry reads all of them, so only when a script asks for it.
	const [entry] = near.some(({ on }) => on !== 'all')
		? await findLiveEntries(project, addressHere(config, pathname))
		: [];
	const here = near.filter(
		({ on, collections, pages }) =>
			on === 'all' ||
			(entry &&
				(on === 'collections'
					? collections.includes(entry.collection)
					: pages.includes(entryId(entry.collection, entry.key)))),
	);
	const items = [
		...integrations,
		...here.map(({ id, place, consent, code }) => ({ key: id, place, consent, code })),
	];
	return scriptPlaces.flatMap((place) => items.filter((item) => item.place === place));
}

/** What the page at this path loads. Nothing in a preview and in the admin. */
export async function findScripts(project: Project, pathname: string): Promise<SiteScripts> {
	if (hasNoScripts() || /^\/admin(\/|$)/.test(pathname)) return [];
	try {
		return await chooseScripts(project, pathname);
	} catch (error) {
		// A broken file of settings must not take the site down.
		logError(error);
		return [];
	}
}
