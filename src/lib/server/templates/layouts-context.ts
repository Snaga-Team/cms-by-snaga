import type { Access } from '../access/access-types.ts';
import type { ApiContext } from '../api-context.ts';
import type { Project, Versions } from '../content/entry-types.ts';
import type { People } from '../content/review-api.ts';
import type { GlobalSet } from '../globals/globals.ts';
import type { Collection } from '../storage/collections.ts';
import type { LayoutKind, LayoutUse } from './templates.ts';

/** Where a template or a section is used. Only what the person may see. */
interface LayoutUses {
	/** Titles for people. */
	places: string[];
	/** The variant that each entry asks for. */
	entries: (Pick<LayoutUse, 'collection' | 'key' | 'locale'> & { variants: string[] })[];
}
/** What is not the same for templates and shared sections. */
export interface LayoutsApi {
	kind: LayoutKind;
	/** Title of the list. */
	title: string;
	findUses(project: Project, access: Access, handle: string): Promise<LayoutUses>;
	/** Collections whose entries show it, and whose fields the elements can take values from. */
	collections(project: Project, layout: GlobalSet): Promise<Collection[]>;
	usage(project: Project, access: Access, layout: GlobalSet, variant?: string): Promise<object>;
}

/** What the handlers of templates and shared sections get. */
export interface LayoutsContext extends Pick<
	ApiContext,
	'project' | 'access' | 'userId' | 'request' | 'query'
> {
	own: LayoutsApi;
	isSection: boolean;
	people: Pick<People, 'account' | 'users' | 'copies'>;
	mayManage: boolean;
}
export interface LayoutContext extends LayoutsContext {
	layout: GlobalSet;
}
export interface VariantContext extends LayoutContext {
	variant: string;
	/** Of this variant. Undefined: it is gone, which only saving gets. */
	versions: Versions | undefined;
	/** Of all variants of the layout. */
	variants: ReadonlyMap<string, Versions>;
}
