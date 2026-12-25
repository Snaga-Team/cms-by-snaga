import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { accountSchema } from './accounts.ts';
import { apiError, notFound, readBody, unconfirmed } from '../responses.ts';

const confirmSchema = z.union([
	z.strictObject({ password: z.string() }),
	z.strictObject({ passkey: z.record(z.string(), z.unknown()) }),
]);
const passwordSchema = accountSchema.pick({ password: true });

/**
 * Answers `/admin/api/profile/…`: the ways the person signs in. Adding a passkey and the second step
 * are calls of Better Auth, see `respond` in `auth.ts`.
 */
export async function handleSignInApi({
	auth,
	session: { id: sessionId, user },
	request,
	path,
	clientAddress,
}: Pick<ApiContext, 'auth' | 'session' | 'request' | 'path' | 'clientAddress'>): Promise<Response> {
	const [, action, id, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();

	if (action === 'confirm' && !id && request.method === 'POST') {
		const body = await readBody(request, confirmSchema);
		if (body.response) return body.response;
		const result = await auth.confirm(request, sessionId, user.id, body.data, clientAddress);
		if (result === 'confirmed') return json({ confirmed: true });
		return result === 'busy'
			? apiError(429, 'busy', 'Too many attempts. Wait a minute and try again.')
			: apiError(422, 'invalid', 'This did not confirm that it is you');
	}
	if (action === 'passkeys' && id && request.method === 'DELETE') {
		if (!auth.isConfirmed(sessionId)) return unconfirmed();
		const result = auth.signInMethods.removePasskey(user.id, id);
		if (result === 'missing') return notFound();
		return result === 'done'
			? json({ removed: true })
			: apiError(409, 'last', 'This is your only way to sign in. Set a password first.');
	}
	if (action === 'password' && !id && request.method === 'POST') {
		if (!auth.isConfirmed(sessionId)) return unconfirmed();
		const body = await readBody(request, passwordSchema);
		if (body.response) return body.response;
		return (await auth.setFirstPassword(user.id, body.data.password))
			? json({ saved: true })
			: apiError(409, 'has-password', 'You already have a password. Change it instead.');
	}
	return notFound();
}
