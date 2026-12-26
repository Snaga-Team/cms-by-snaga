/**
 * Components with values that a person tries out in the section Components. They are only in the
 * memory of the server: nothing here gets into a file, a working copy or a page of a visitor.
 */
import { PAGES } from '../../admin-path.ts';
import { labelOfComponent, own, type CompositionNode } from '../../composition.ts';
import { can, canSection, type Access } from '../access/access.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { originOf, type Project } from '../content/entry-files.ts';
import { errorLog } from '../log.ts';
import { listCollections } from '../storage/collections.ts';
import { componentsOf } from './components.ts';
import { previewAt, type PreviewRequest } from './preview-request.ts';

const logError = errorLog('Components');

/** Whoever sees templates or something that is made of elements. */
export async function maySeeComponents(project: Project, access: Access): Promise<boolean> {
	if (canSection(access, 'templates', 'view')) return true;
	const { root, config } = project;
	for (const collection of await listCollections(root)) {
		if (!config.sites.some(({ locale }) => can(access, 'view', collection.handle, locale)))
			continue;
		try {
			const { fields } = await readBlueprint(root, collection);
			if (fields.some(({ type }) => type === 'visual_editor')) return true;
		} catch (error) {
			// One broken blueprint must not close the admin.
			logError(error);
		}
	}
	return false;
}

/** One for each open tab, so two of them do not show the values of each other. */
export const tabPattern = /^[a-z0-9]{1,40}$/;
const DEMO_ID = /^!([a-z][a-z0-9_]*)\/([a-z0-9]{1,40})$/;
/** No page of the site: whoever may not see the demo gets the same answer as for any wrong address. */
const DEMO_PATH = '/snaga-component';
/** No file can have such a name. */
const NO_KEY = '!demo';

const demos = new Map<string, CompositionNode>();
const MOST_DEMOS = 100;
const keyOf = ({ root }: Project, userId: string, component: string, tab: string) =>
	JSON.stringify([root, userId, component, tab]);

/** The caller has checked the values. Returns the address that shows them to this person. */
export function keepDemo(
	project: Project,
	userId: string,
	component: string,
	tab: string,
	node: CompositionNode,
): string {
	const key = keyOf(project, userId, component, tab);
	demos.delete(key);
	demos.set(key, node);
	for (const oldest of demos.keys()) {
		if (demos.size <= MOST_DEMOS) break;
		demos.delete(oldest);
	}
	return previewAt(`${project.config.sites[0]!.prefix}${DEMO_PATH}`, `!${component}/${tab}`);
}

export const isDemoId = (id: string) => id.startsWith('!');
/** Undefined for another person, without the right and after a restart of the server. */
export async function readDemo(
	project: Project,
	access: Access,
	userId: string,
	id: string,
): Promise<Pick<PreviewRequest, 'entry' | 'edits' | 'demo'> | undefined> {
	const [, component, tab] = DEMO_ID.exec(id) ?? [];
	if (!component || !tab) return undefined;
	const node = demos.get(keyOf(project, userId, component, tab));
	const components = componentsOf(project.root);
	if (!node || !own(components, component)) return undefined;
	if (!(await maySeeComponents(project, access))) return undefined;
	const demo = [node];
	return {
		entry: {
			collection: PAGES,
			key: NO_KEY,
			locale: originOf(project),
			data: { title: labelOfComponent(components, component), editor: demo },
			inherited: [],
		},
		edits: [],
		demo,
	};
}
