import { createHash } from 'node:crypto';

/** Of an answer that is not a page. Nothing in it runs, also when its address is opened by itself. */
const DATA_POLICY = "default-src 'none'; frame-ancestors 'none'";

/** Adds what the answer does not say itself: a site can have headers of its own. */
export function withSafeHeaders(response: Response, { isApi }: { isApi: boolean }): Response {
	// Headers of an answer that the site took from elsewhere cannot be changed.
	const safe = new Response(response.body, response);
	const add = (name: string, value: string) => {
		if (!safe.headers.has(name)) safe.headers.set(name, value);
	};
	add('x-content-type-options', 'nosniff');
	add('referrer-policy', isApi ? 'same-origin' : 'strict-origin-when-cross-origin');
	const isData = safe.headers.get('content-type')?.startsWith('application/json');
	if (isApi && isData) add('content-security-policy', DATA_POLICY);
	return safe;
}

/**
 * The page of the admin comes without content, so its only inline scripts are those of SvelteKit.
 * They are named by hash, and anything else that gets into the page does not run.
 */
export function adminPolicy(html: string): string {
	const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([^]*?)<\/script>/g)].map(
		([, code = '']) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
	);
	return [
		`script-src ${["'self'", ...hashes].join(' ')}`,
		"object-src 'none'",
		"base-uri 'none'",
		"frame-ancestors 'self'",
	].join('; ');
}
