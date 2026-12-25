import { json } from '@sveltejs/kit';
import type { z } from 'zod';
import { isTooDeep, NESTED_TOO_DEEPLY } from '../structure.ts';
import { DiskError } from './assets/s3.ts';
import { errorLog } from './log.ts';

const logError = errorLog('Disks');

export function apiError(status: number, code: string, message: string, details: object = {}) {
	return json({ error: code, message, ...details }, { status });
}

/** One answer for "does not exist" and "you may not see it". */
export const notFound = () => apiError(404, 'not-found', 'Not found');

export const forbidden = (message = 'Your role does not allow this') =>
	apiError(403, 'forbidden', message);

/** For changes of the ways to sign in, which an open browser alone must not allow. */
export const unconfirmed = () => apiError(403, 'unconfirmed', 'Confirm that it is you first');

export async function readBody<T>(request: Request, schema: z.ZodType<T>) {
	const body: unknown = await request.json().catch(() => undefined);
	// Before the schema, which would follow the value down.
	if (isTooDeep(body)) {
		return { response: apiError(422, 'invalid', NESTED_TOO_DEEPLY, { errors: [] }) };
	}
	const result = schema.safeParse(body);
	if (result.success) return { data: result.data };
	const errors = result.error.issues.map(({ path, message }) => ({
		handle: path.join('.'),
		message,
	}));
	return { response: apiError(422, 'invalid', 'Check the highlighted fields', { errors }) };
}

/** Undefined for a request that is too large. */
export async function limitBody(request: Request, most: number): Promise<Request | undefined> {
	const declared = request.headers.get('content-length');
	if (declared !== null) return Number(declared) <= most ? request : undefined;
	if (!request.body) return request;
	// A proxy may send the body in parts, without its length.
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	for await (const chunk of request.body) {
		size += chunk.length;
		if (size > most) return undefined;
		chunks.push(chunk);
	}
	return new Request(request.url, {
		method: request.method,
		headers: request.headers,
		body: new Blob(chunks),
	});
}

const diskProblems: Record<string, string> = {
	EACCES: 'The server has no permission to write to the site folder',
	EPERM: 'The server has no permission to write to the site folder',
	EROFS: 'The site folder is read-only',
	ENOSPC: 'The disk of the server is full',
};

/** For failed writes. Throws again when the reason is not something the user can act on. */
export function diskError(error: unknown): Response {
	if (error instanceof DiskError) {
		logError(error);
		return apiError(502, 'disk', `${error.message}. Try again later.`);
	}
	const code = error instanceof Error && 'code' in error ? String(error.code) : '';
	if (!Object.hasOwn(diskProblems, code)) throw error;
	logError(error);
	return apiError(500, 'disk', `${diskProblems[code]}. Nothing was changed.`);
}
