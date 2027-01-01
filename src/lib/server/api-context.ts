// Types only: handlers import this module, the router imports the handlers.
import type { Access, Session } from './access/access-types.ts';
import type { Auth } from './access/auth.ts';
import type { Project } from './content/entry-types.ts';
import type { GitSettings } from './git/git.ts';
import type { Mailer } from './access/mail.ts';
import type { Updates } from './utilities/updates.ts';

/**
 * What a handler of the signed-in API gets. A handler names the fields it needs with `Pick`
 * and narrows `auth` in the same way, so that a test builds only those.
 */
export interface ApiContext {
	project: Project;
	auth: Auth;
	/** Rights of the person at the start of the request. */
	access: Access;
	session: Session;
	/** The signed-in person. */
	userId: string;
	request: Request;
	/** After `/admin/api/`. */
	path: string;
	query: URLSearchParams;
	/** Undefined: the site sends no email. */
	mailer: Mailer | undefined;
	git: GitSettings | undefined;
	updates: Updates;
	clientAddress: string | undefined;
	/** Rights at a later moment, for a connection that stays open. */
	recheck: () => Promise<Access | undefined>;
}
