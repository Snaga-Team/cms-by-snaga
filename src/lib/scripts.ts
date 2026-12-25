import { z } from 'zod';
import { entryIdPattern } from './relations.ts';

/** `essential` needs no consent. The site gives it for the others, see `setConsent`. */
export const consentCategories = ['essential', 'functional', 'analytics', 'marketing'] as const;
export type ConsentCategory = (typeof consentCategories)[number];
/** In the order in which a browser reads the page. */
export const scriptPlaces = ['head', 'body_start', 'body_end'] as const;
export type ScriptPlace = (typeof scriptPlaces)[number];
export const scriptEnvironments = ['production', 'staging', 'all'] as const;

const providers = {
	google_analytics: {
		pattern: /^G-[A-Z0-9]{4,20}$/,
		message: 'Enter a measurement ID starting with G-.',
	},
	google_tag_manager: {
		pattern: /^GTM-[A-Z0-9]{4,20}$/,
		message: 'Enter a container ID starting with GTM-.',
	},
} as const;
export type Provider = keyof typeof providers;
export const providerNames = Object.keys(providers) as Provider[];

/** One provider on one site. The pattern of `id` also keeps it safe inside of a script. */
const integrationSchema = z
	.strictObject({
		provider: z.enum(providerNames),
		/** Its locale. */
		site: z.string().min(1).max(20),
		id: z.string(),
		enabled: z.boolean(),
		consent: z.enum(consentCategories),
	})
	.superRefine(({ provider, id }, context) => {
		const { pattern, message } = providers[provider];
		if (!pattern.test(id)) context.addIssue({ code: 'custom', path: ['id'], message });
	});
export type Integration = z.infer<typeof integrationSchema>;
export const integrationKey = ({ provider, site }: Pick<Integration, 'provider' | 'site'>) =>
	`${provider}.${site}`;
export const integrationsSchema = z
	.array(integrationSchema)
	.max(400)
	.refine((list) => new Set(list.map(integrationKey)).size === list.length, 'Each site has one ID');

const scriptSchema = z
	.strictObject({
		id: z.string().regex(/^[a-f0-9]{12}$/),
		name: z.string().trim().min(1, 'Script name is required').max(80, 'Use up to 80 characters'),
		description: z.string().trim().max(200, 'Use up to 200 characters'),
		enabled: z.boolean(),
		place: z.enum(scriptPlaces),
		sites: z.union([z.literal('all'), z.array(z.string()).min(1, 'Choose at least one site')]),
		environment: z.enum(scriptEnvironments),
		on: z.enum(['all', 'collections', 'pages']),
		collections: z.array(z.string().regex(/^[a-z0-9_-]+$/)).max(200),
		/** `pages/contact`: the same page in all languages, wherever it moves. */
		pages: z.array(z.string().regex(entryIdPattern)).max(200),
		consent: z.enum(consentCategories),
		code: z
			.string()
			.max(50_000, 'Use up to 50,000 characters')
			.refine((code) => code.trim() !== '', 'Code is required'),
	})
	.superRefine(({ on, ...script }, context) => {
		if (on === 'all' || script[on].length > 0) return;
		const message = `Choose at least one ${on === 'pages' ? 'page' : 'collection'}`;
		context.addIssue({ code: 'custom', path: [on], message });
	});
/** HTML of a person that visitors get on the site. The order of the list is the order of loading. */
export type CustomScript = z.infer<typeof scriptSchema>;
export const scriptsSchema = z
	.array(scriptSchema)
	.max(100, 'Use up to 100 scripts')
	.refine((list) => new Set(list.map(({ id }) => id)).size === list.length, 'Ids repeat');

/** What a page has to load. */
export interface SiteScript {
	key: string;
	place: ScriptPlace;
	consent: ConsentCategory;
	code: string;
}
export type SiteScripts = SiteScript[];

/**
 * The page of a test, for `TEST_LOADER` in an `<iframe sandbox="allow-scripts">`: without `allow-same-origin` it has
 * no cookies and cannot reach the admin around it. It tells what goes wrong by `postMessage`.
 */
export function testPage({ place, code }: Pick<CustomScript, 'place' | 'code'>): string {
	const at = (one: ScriptPlace) => (one === place ? code : '');
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<title>Test page</title>
<script>
(() => {
	const tell = (text) => parent.postMessage({ snagaTest: String(text).slice(0, 500) }, '*');
	addEventListener('error', (event) => {
		const { target } = event;
		tell(target === window ? event.message : 'Did not load: ' + (target.src || target.href));
	}, true);
	addEventListener('unhandledrejection', (event) => tell(event.reason));
})();
</script>
${at('head')}
</head>
<body>
${at('body_start')}
<p>This is an empty test page.</p>
${at('body_end')}
</body>
</html>`;
}

/** An empty page that turns into the one that the admin around it sends, once. */
export const TEST_LOADER = `<!doctype html>
<title>Test page</title>
<script>
addEventListener('message', ({ source, data }) => {
	if (source !== parent || typeof data?.snagaPage !== 'string') return;
	document.open();
	document.write(data.snagaPage);
	document.close();
});
parent.postMessage({ snagaTestReady: true }, '*');
</script>`;
