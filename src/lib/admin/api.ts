import type { ApiAnswer, ApiMethod } from '../api-routes.ts';

export interface FieldError {
	handle: string;
	message: string;
}

export type ApiResult<T> =
	| { ok: true; status: number; data: T }
	| { ok: false; status: number; message: string; errors: FieldError[]; details: unknown };

/**
 * Calls `/admin/api`. Never throws: status 0 means that the server did not answer. The answer has the
 * type that `api-routes.ts` gives for the method and the address.
 */
export const api = <Method extends ApiMethod, const Address extends string>(
	method: Method,
	path: Address,
	body?: unknown,
): Promise<ApiResult<ApiAnswer<Method, Address>>> => apiAs(method, path, body);

/** `api` for an address that does not say which route it is, so the caller says what comes back. */
export async function apiAs<T>(
	method: ApiMethod,
	path: string,
	body?: unknown,
): Promise<ApiResult<T>> {
	try {
		const response = await fetch(`/admin/api/${path}`, {
			method,
			headers: body === undefined ? undefined : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		const data = await response.json().catch(() => undefined);
		if (response.ok) return { ok: true, status: response.status, data };
		return {
			ok: false,
			status: response.status,
			message: data?.message ?? 'Something went wrong. Try again.',
			errors: data?.errors ?? [],
			details: data,
		};
	} catch {
		return {
			ok: false,
			status: 0,
			message: 'The server did not answer. Check your connection and try again.',
			errors: [],
			details: undefined,
		};
	}
}

export async function signOut() {
	const result = await api('POST', 'auth/sign-out', {});
	if (result.ok) location.assign('/admin/login');
	return result;
}
