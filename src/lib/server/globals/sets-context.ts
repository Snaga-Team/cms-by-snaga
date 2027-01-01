import type { z } from 'zod';
import type { Access } from '../access/access-types.ts';
import type { ApiContext } from '../api-context.ts';
import type { Blueprint } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../../field-types.ts';
import type { LocaleStatus } from '../content/content-types.ts';
import type { Project, Versions } from '../content/entry-types.ts';
import type { People } from '../content/review-api.ts';
import type { GlobalSet, SetKind } from './globals.ts';

/** A set with everything that is known about it. */
export interface KnownSet {
	set: GlobalSet;
	/** Of all locales. */
	versions: ReadonlyMap<string, Versions>;
	blueprint: Blueprint;
	locales: LocaleStatus[];
}

/** What is not the same for global sets and menus. */
export interface SetsApi {
	kind: SetKind;
	/** The right in a role. */
	section: 'globals' | 'navigation';
	/** Title of the section. */
	title: string;
	/** Checks a new set. `blueprint` is for its file, besides the title. */
	create: z.ZodType<{ title: string; handle: string; blueprint: object }>;
	describeRow(project: Project, known: KnownSet): object | Promise<object>;
	describeView(
		project: Project,
		access: Access,
		known: KnownSet,
		locale: string,
	): object | Promise<object>;
	/** `GET …/<handle>/<area>?locale=…`: what a field of the form finds by typing. */
	choices: {
		area: string;
		find(project: Project, access: Access, locale: string, query: URLSearchParams): Promise<object>;
	};
	/** Links in `changes` to what the person does not see. */
	refuse(
		project: Project,
		access: Access,
		known: KnownSet,
		locale: string,
		changes: Record<string, unknown>,
	): Promise<FieldError[]>;
}

/** What the handlers of global sets and menus get. */
export interface SetsContext extends Pick<
	ApiContext,
	'project' | 'access' | 'userId' | 'request' | 'query'
> {
	own: SetsApi;
	people: Pick<People, 'account' | 'users'>;
	mayManage: boolean;
	/** Of the site, the origin first. */
	locales: string[];
	origin: string;
}
export interface SetContext extends SetsContext {
	set: GlobalSet;
}
