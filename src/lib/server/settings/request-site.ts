import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestEvent } from '@sveltejs/kit';
import type { SnagaConfig } from '../../index.ts';
import { addressOn, siteAt, siteWithHost, type Site } from '../../sites.ts';

/** The host that the visitor has asked for. */
const hosts = new AsyncLocalStorage<string | undefined>();
type Sites = Pick<SnagaConfig, 'sites'>;

/**
 * Not from `event.url`: with `ORIGIN` set every request has that address. A request that the site
 * makes to itself has no host, so it has the one of the visit that it is a part of. The header can
 * say anything: it only chooses between sites that are in the settings.
 */
export function onHost<T>(request: Request, answer: () => T): T {
	const name = process.env.HOST_HEADER?.trim() || 'host';
	return hosts.run(request.headers.get(name)?.toLowerCase() ?? hosts.getStore(), answer);
}
export const requestHost = (): string | undefined => hosts.getStore();

/** The site whose own domain the request came to. The domain of the CMS is never one of them. */
export function siteOfHost({ sites }: Sites): Site | undefined {
	const host = hosts.getStore();
	const main = process.env.ORIGIN && URL.parse(process.env.ORIGIN)?.host;
	return host === main ? undefined : siteWithHost(sites, host);
}

/** The address of a page at this path of the domain that was asked for, see `addressOn`. */
export const addressHere = (config: Sites, pathname: string): string =>
	addressOn(siteOfHost(config) ?? {}, pathname);

export const siteHere = (config: Sites, pathname: string): Site =>
	siteAt(config.sites, addressHere(config, pathname));

/** The address of the site itself, with the domain that was asked for. */
export const originHere = (config: Sites, origin: string): string =>
	siteOfHost(config)?.domain ?? origin;

export function clientAddress(event: RequestEvent): string | undefined {
	try {
		return event.getClientAddress();
	} catch {
		// `ADDRESS_HEADER` is set, but the request did not come through the proxy.
		return undefined;
	}
}
