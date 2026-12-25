import type { Accounts } from './accounts.ts';
import { AUTH_PATH, withAddress, type createBetterAuth } from './auth-settings.ts';
import type { createInvitations } from './invitations.ts';
import { SSO_PAGE, SSO_PROVIDER, type SsoSettings } from './sso.ts';

export type SsoSignInSettings = SsoSettings & {
	withRole: (role: string, assign: () => boolean) => Promise<boolean>;
};

/** Sign-in through the provider: the way there and the first visit of an invited person. */
export function createSsoSignIn(
	auth: Pick<ReturnType<typeof createBetterAuth>, 'handler'>,
	accounts: Pick<Accounts, 'hasUser' | 'accept'>,
	invitations: ReturnType<typeof createInvitations>,
	sso: SsoSignInSettings | undefined,
	origin: string | undefined,
) {
	/** An invited person needs no link from the email: the provider confirms the address itself. */
	async function welcome(email: string, name: string): Promise<void> {
		const invitation = invitations.findByEmail(email);
		if (!invitation || accounts.hasUser(email)) return;
		await sso!.withRole(invitation.role, () =>
			accounts.accept(() => invitations.findByEmail(email), {
				name: name.slice(0, 100) || email.split('@')[0]!,
				sso: true,
			}),
		);
	}

	/**
	 * Where to send the person who signs in through the provider, and the cookies that recognize
	 * them on the way back to `returnTo`. Undefined when the provider does not answer.
	 */
	async function startSso(request: Request, returnTo: string, clientAddress: string | undefined) {
		if (!sso) return undefined;
		const headers = withAddress(request.headers, clientAddress);
		headers.delete('content-length');
		const errorPage = `${SSO_PAGE}?next=${encodeURIComponent(returnTo)}`;
		const response = await auth.handler(
			new Request(new URL(`${AUTH_PATH}/sign-in/social`, request.url), {
				method: 'POST',
				headers,
				body: JSON.stringify({
					provider: SSO_PROVIDER,
					callbackURL: new URL(returnTo, origin).href,
					errorCallbackURL: new URL(errorPage, origin).href,
					disableRedirect: true,
				}),
			}),
		);
		if (!response.ok) return undefined;
		const { url } = (await response.json()) as { url: string };
		return { url, setCookie: response.headers.getSetCookie() };
	}

	return { welcome, startSso };
}
