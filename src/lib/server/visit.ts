import { redirect, type RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { PREVIEW_MARK } from '../preview/messages.ts';
import { CLOSED } from '../indexing.ts';
import { canSection, readAccess } from './access/access.ts';
import type { Auth } from './access/auth.ts';
import { assetIdsIn } from './blueprints/references-in.ts';
import { isDemoMode, isReading, refuseInDemo } from './demo-mode/demo-mode.ts';
import type { Project } from './content/entry-types.ts';
import type { Mailer } from './access/mail.ts';
import { previewIdIn, readShown, trialsOf } from './visual/preview.ts';
import { isImportPreviewId } from './import/import-page.ts';
import { importShown } from './import/import-shown.ts';
import { isImportImage, serveImportImage, standInOf } from './import/preview-image.ts';
import { inPreview, withoutScripts, type PreviewRequest } from './visual/preview-request.ts';
import { afterForm, answerForm, createLimit } from './forms/public-forms.ts';
import { isInTrials } from './styles/site-fonts.ts';
import { servePublicAsset } from './assets/public-assets.ts';
import { findRedirect } from './seo/redirects.ts';
import { findShared, isShareId } from './visual/share-api.ts';
import { serveIndexFile } from './seo/site-index.ts';
import { clientAddress, originHere } from './settings/request-site.ts';
import { maySeeStyles } from './styles/styles-api.ts';
import { inVisit } from './one-visit.ts';
import { firstPageAddress, withListPage } from './visual/list-pages.ts';
import { sampleSearch, searchSite, withVisitor } from './search/site-search.ts';
import type { SearchQuestion } from './search/site-search-types.ts';
import { errorLog } from './log.ts';

const logError = errorLog('Server');

const isShown = (asset: string, shown: Pick<PreviewRequest, 'entry' | 'edits'> | undefined) =>
	assetIdsIn([shown?.entry.data, shown?.edits.map(({ data }) => data)]).has(asset);

/** An ordinary visit of the site. */
async function visit(
	event: RequestEvent,
	resolve: Parameters<Handle>[0]['resolve'],
	project: Project,
): Promise<Response> {
	const { origin, pathname } = event.url;
	const site = { origin: originHere(project.config, origin), pathname };
	const file = await serveIndexFile(project, site);
	if (file) return file;
	const found = await findRedirect(project, event.url).catch((error: unknown) => {
		// A broken file of redirects must not take the whole site down.
		logError(error);
		return undefined;
	});
	const first = found ? undefined : await firstPageAddress(project, event.url);
	if (!found && first === undefined) return resolve(event);
	const { status, to } = found ?? { status: 301 as const, to: first };
	if (to === undefined) {
		const answer = await resolve(event);
		// The site draws its own page of an error.
		return event.isDataRequest
			? answer
			: new Response(answer.body, { status, headers: answer.headers });
	}
	// SvelteKit has a form of its own for a visit without a page load.
	if (event.isDataRequest) redirect(status, to, { external: true });
	// A browser would keep a permanent answer after the page is back at its address.
	return new Response(null, { status, headers: { location: to, 'cache-control': 'no-cache' } });
}

/** Answers everything outside the admin: files, forms, the site and its previews. */
export function createSiteResponder(
	getAuth: () => Promise<Auth>,
	project: Project,
	getMailer: () => Mailer | undefined,
) {
	const limit = createLimit();
	const find = (question: SearchQuestion) => searchSite(project, question);
	const sample = (question: Omit<SearchQuestion, 'query'>) => sampleSearch(project, question);
	const respond = async (
		event: RequestEvent,
		resolve: Parameters<Handle>[0]['resolve'],
		pathname: string,
		isAsset: boolean,
	): Promise<Response> => {
		const id = previewIdIn(event.request);
		const findShown = async () => {
			if (id === undefined) return undefined;
			const auth = await getAuth();
			if (isShareId(id)) return findShared(project, auth, event.request.headers, id);
			const session = await auth.getSession(event.request.headers, { extend: false });
			if (!session) return undefined;
			const access = await readAccess(project.root, session.user);
			const shown = isImportPreviewId(id)
				? await importShown({ project, access, userId: session.user.id, auth }, id)
				: await readShown(project, auth.copies, access, session.user.id, id);
			if (!shown) return undefined;
			const seesStyles = await maySeeStyles(project, access);
			return {
				...shown,
				seesGlobals: canSection(access, 'globals', 'view'),
				styles: seesStyles ? trialsOf(project, session.user.id) : undefined,
			};
		};
		if (isAsset) {
			return servePublicAsset(project.root, event.request, pathname, async (asset) => {
				const shown = await findShown();
				if (isShown(asset, shown)) return true;
				return !!shown?.styles && isInTrials(project.root, shown.styles, asset);
			});
		}
		// A picture of an old site, for the preview of an import entry only. Its address is not a file.
		if (isImportImage(pathname)) {
			const stand = standInOf(pathname);
			const url = stand && (await findShown())?.remote?.get(stand);
			return url ? serveImportImage(url) : new Response('Not found', { status: 404 });
		}
		const answered = await answerForm(event, {
			project,
			submissions: async () => (await getAuth()).submissions,
			mailer: getMailer,
			limit,
			address: clientAddress(event),
			// Also when the preview is over by now: the person did not mean to send anything.
			isTest: id !== undefined || isDemoMode(),
		});
		if (answered) return answered;
		// Actions of the site itself: the CMS does not know what they change.
		if (isDemoMode() && !isReading(event.request.method)) return refuseInDemo();
		const shown = await findShown();
		// Without the right it is an ordinary visit, and nothing tells that there is more to see.
		if (id === undefined || !shown) {
			const answer = () =>
				afterForm(event.request, () =>
					inVisit(() => withListPage(event.url, () => visit(event, resolve, project), { find })),
				);
			return id === undefined ? answer() : withoutScripts(answer);
		}
		const answer = await withoutScripts(() =>
			inPreview({ id, pathname: event.url.pathname, ...shown }, () =>
				afterForm(event.request, () =>
					inVisit(() =>
						withListPage(
							event.url,
							() =>
								resolve(event, {
									transformPageChunk: ({ html }) =>
										isShareId(id) ? html : html.replace('<html', `<html ${PREVIEW_MARK}`),
								}),
							{ find, sample: isShareId(id) ? undefined : sample },
						),
					),
				),
			),
		);
		// Headers of an answer that the site took from elsewhere cannot be changed.
		const response = new Response(answer.body, answer);
		response.headers.set('cache-control', 'private, no-store');
		response.headers.set('x-robots-tag', CLOSED);
		if (!response.headers.has('content-security-policy')) {
			response.headers.set('content-security-policy', "frame-ancestors 'self'");
		}
		return response;
	};
	const answer: typeof respond = (event, ...rest) =>
		withVisitor(clientAddress(event), () => respond(event, ...rest));
	return answer;
}
