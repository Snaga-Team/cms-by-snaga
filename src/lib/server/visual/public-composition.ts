import { assetUses, defaultAlt } from '../../asset-types.ts';
import { bindingsOf, fileMisfit, misfit, suppliedTo, type Source } from '../../bindings.ts';
import {
	BODY,
	compositionProblem,
	isComposition,
	labelOfComponent,
	own,
	sectionsIn,
	SHARED,
	withBody,
	type CompositionNode,
	PAGE_BODY,
	pageBodyIn,
} from '../../composition.ts';
import { richTextToHtml } from '../../rich-text.ts';
import type { SiteComposition, SiteNode } from '../../site/composition.ts';
import { isValues, valueAt } from '../../structure.ts';
import type { StyleProperty } from '../../style-properties.ts';
import { entriesOf, partMark } from '../../styles.ts';
import type { Variable } from '../../theme.ts';
import { findAssets } from '../assets/assets.ts';
import type { Auth } from '../access/auth.ts';
import { isEmpty, typeError } from '../blueprints/field-checks.ts';
import { readBlueprint, readGlobalBlueprint } from '../blueprints/blueprint-read.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import { listCollections } from '../storage/collections.ts';
import { componentsOf } from './components.ts';
import { originOf, type Project } from '../content/entry-files.ts';
import { type LiveEntry, type LiveValues } from '../content/live-entries.ts';
import { findGlobal } from '../globals/globals.ts';
import { findMenu } from '../navigation/menus.ts';
import { editedIn, hidesGlobals, isPreview, isPreviewed, nodesIn } from './preview-request.ts';
import { findFiles, findImages } from '../assets/public-assets.ts';
import { findForms } from '../forms/public-forms.ts';
import { findEntriesIn, findLink, findPeople } from '../content/public-relations.ts';
import { findTermsIn } from '../taxonomies/public-terms.ts';
import {
	layersOf,
	shownStyles,
	variableFits,
	variablesCss,
	type SharedStyles,
	pageCss,
} from '../styles/shared-styles.ts';
import { sheetOf } from '../styles/styles.ts';
import { findSection, layoutOf } from '../templates/templates.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Templates');

type Accounts = Pick<Auth, 'account'>;

/** Turns values of the fields into what a component needs. */
function reader(project: Project, accounts: Accounts) {
	const readProps = async (fields: Field[], values: LiveValues) => {
		const read: [string, unknown][] = [];
		for (const field of fields) {
			const value = own(values.data, field.handle);
			// A component gets a value of the right type or none.
			if (isEmpty(value) || typeError(field, value)) continue;
			read.push([field.handle, await readValue(field, value, values)]);
		}
		return Object.fromEntries(read.filter(([, value]) => value !== undefined));
	};
	const readInside = (fields: Field[], data: Record<string, unknown>, values: LiveValues) =>
		readProps(fields, {
			...values,
			data,
			inherited: values.inherited.length > 0 ? Object.keys(data) : [],
		});
	const readValue = async (field: Field, value: unknown, values: LiveValues): Promise<unknown> => {
		const { handle } = field;
		// Only this value decides whether the texts inside are of another language.
		const one = {
			...values,
			inherited: values.inherited.includes(handle) ? [handle] : [],
		};
		switch (field.type) {
			case 'assets': {
				const found = [];
				for (const use of assetUses(value)) {
					const single = { ...one, data: { ...one.data, [handle]: [use] } };
					const file = [
						...(await findImages(project, single, handle)),
						...(await findFiles(project, single, handle)),
					];
					found.push(...file);
				}
				return field.max === 1 ? found[0] : found;
			}
			case 'link':
				return findLink(project, one, handle);
			case 'entries':
				return findEntriesIn(project, one, handle);
			case 'taxonomy':
				return findTermsIn(project, one, handle);
			case 'users':
				return findPeople(accounts, one, handle);
			case 'forms': {
				const forms = await findForms(project, one, handle);
				return field.max === 1 ? forms[0] : forms;
			}
			case 'menu':
				return findMenu(project, value as string, values.locale);
			case 'rich_text':
				return richTextToHtml(value);
			case 'group':
				return isValues(value) ? readInside(field.fields, value, one) : undefined;
			case 'repeater':
				return Promise.all(
					(value as Record<string, unknown>[]).map((row) => readInside(field.fields, row, one)),
				);
			default:
				return value;
		}
	};
	return readProps;
}

interface Supplied {
	value: unknown;
	/** The text is of the origin locale. */
	isInherited: boolean;
}

/** Reads the sources of properties. Undefined when there is nothing to show. */
function supplier(project: Project, entry: LiveValues, entryFields: readonly Field[]) {
	const { root } = project;
	return async (prop: Field, source: Source): Promise<Supplied | undefined> => {
		const take = (
			fields: readonly Field[],
			handle: string,
			from: Pick<LiveValues, 'data' | 'inherited'> | undefined,
		) => {
			const field = fields.find((one) => one.handle === handle);
			if (!from || !field || misfit(prop, field)) return undefined;
			const value = own(from.data, handle);
			return { value, isInherited: from.inherited.includes(handle) };
		};
		if ('entry' in source) return take(entryFields, source.entry, entry);
		if ('global' in source) {
			if (hidesGlobals()) return undefined;
			const fields = (await readGlobalBlueprint(root, source.global))?.fields ?? [];
			return take(fields, source.field, await findGlobal(project, source.global, entry.locale));
		}
		const { file, text } = source;
		const [{ asset: id }] = file;
		const asset = (await findAssets(root, new Set([id]), { stale: true })).get(id);
		if (!asset || fileMisfit(prop, text, asset.type)) return undefined;
		if (text !== undefined) {
			const value = defaultAlt({ alt: asset[text] ?? {} }, entry.locale, originOf(project));
			return { value, isInherited: false };
		}
		return { value: prop.type === 'link' ? { asset: id } : file, isInherited: false };
	};
}

/** An entry in another language can take a page from the origin whole or only some of its texts. */
function inheritedIn({ inherited }: LiveValues, field: string): Kind['isInherited'] {
	const names = new Set(inherited);
	return names.has(field) ? () => true : (id, prop) => names.has(`${field}.${id}.${prop}`);
}

/** Undefined for what only a file edited by hand can have. The rest of the page is fine. */
function readable(value: unknown, where: string): CompositionNode[] | undefined {
	if (isEmpty(value)) return undefined;
	const problem = compositionProblem(value);
	if (!problem) return value as CompositionNode[];
	logError(`${where} ${problem}`);
	return undefined;
}

interface Kind {
	/** Set for elements that the person edits now. */
	mark: string | undefined;
	/** The value of the element was written in the origin locale. */
	isInherited: (id: string, prop: string) => boolean;
	/** What stands in the place of Body. */
	body?: SiteNode[];
	/** The elements are of a shared section, which has no others inside. */
	isShared?: boolean;
	sheet: PageSheet;
}
/** The CSS of all elements of a page. */
interface PageSheet {
	shared: SharedStyles;
	/** The same section can stand on a page twice, and its rules are needed once. */
	rules: Set<string>;
	/** Those that the rules use. */
	variables: Map<string, Variable>;
}
const openSheet = async ({ root }: Project): Promise<PageSheet> => ({
	shared: await shownStyles(root),
	rules: new Set(),
	variables: new Map(),
});
/** Whether a property can have the variable. Those that it can have go with the CSS of the page. */
const user =
	({ shared, variables }: PageSheet) =>
	(handle: string, property: StyleProperty): boolean => {
		const variable = shared.variables.get(handle);
		if (!variable || !variableFits(variable, property)) return false;
		variables.set(handle, variable);
		return true;
	};
/** Addresses of the pictures in the styles. */
async function picturesOf(project: Project, entry: LiveValues, nodes: readonly CompositionNode[]) {
	const addresses = new Map<string, string>();
	for (const { value } of nodes.flatMap(({ styles }) => entriesOf(styles))) {
		if (typeof value === 'string') continue;
		const [image] = await findImages(
			project,
			{ ...entry, data: { ...entry.data, image: value }, inherited: [] },
			'image',
		);
		if (image) addresses.set(value[0]!.asset, image.src);
	}
	return addresses;
}
/** `layouts`: the elements of the template and those of the entry, the weaker first. */
async function addPageCss(
	project: Project,
	entry: LiveValues,
	layouts: readonly (readonly CompositionNode[])[],
	sheet: PageSheet,
) {
	const pages = layouts.flatMap((nodes) => pageBodyIn(nodes) ?? []);
	const addresses = await picturesOf(project, entry, pages);
	const addressOf = (asset: string) => addresses.get(asset);
	const css = pageCss(sheet.shared, pages, addressOf, user(sheet), isPreview());
	if (css) sheet.rules.add(css);
}
/** A person edits a template or a section now, so nothing else on the page is marked. */
const editsLayout = () =>
	isPreview() && (editedIn('templates') ?? editedIn('sections')) !== undefined;
async function readNodes(
	project: Project,
	accounts: Accounts,
	entry: LiveValues,
	entryFields: readonly Field[],
	nodes: readonly CompositionNode[],
	{ mark, isInherited, body, isShared, sheet }: Kind,
): Promise<SiteNode[]> {
	const components = body ? withBody(componentsOf(project.root)) : componentsOf(project.root);
	const readProps = reader(project, accounts);
	const supply = supplier(project, entry, entryFields);
	/** Classes for the parts of the element. In the editor every part has a mark too. */
	const readStyles = async (node: CompositionNode, parts: Record<string, string>) => {
		const { id } = node;
		const { shared, rules } = sheet;
		const addresses = await picturesOf(project, entry, [node]);
		const found = sheetOf(
			id,
			layersOf(shared, node, parts),
			parts,
			(asset) => addresses.get(asset),
			user(sheet),
			mark !== undefined,
		);
		if (found) rules.add(found.css);
		const classes = Object.keys(parts).flatMap((part) => {
			const names = [
				found && own(found.classes, part),
				mark !== undefined && partMark(id, part),
			].filter(Boolean);
			return names.length > 0 ? [[part, names.join(' ')] as const] : [];
		});
		return classes.length > 0 ? { styles: Object.fromEntries(classes) } : {};
	};
	/** The elements of the definition stand here. The site shows nothing around them. */
	const readShared = async (node: CompositionNode, place: Omit<SiteNode, 'props' | 'slots'>) => {
		const [found] = sectionsIn([{ ...node, slots: {} }]);
		if (!found) return mark === undefined ? [] : [{ ...place, props: {}, slots: {} }];
		const { section, variant } = found;
		const edit = editedIn('sections', section);
		const inside = edit
			? readable(nodesIn(edit), 'A section')
			: await findSection(project.root, section, variant);
		if (!inside && mark === undefined && !edit) return [];
		const children = await readNodes(project, accounts, entry, [], inside ?? [], {
			mark: edit && 'editor',
			isInherited: () => false,
			isShared: true,
			sheet,
		});
		const shown = { ...place, props: {}, slots: { children } };
		// The form of a global set finds the part of the page by the name of its section.
		return [editedIn('globals') ? { ...shown, section } : shown];
	};
	const read = async (node: CompositionNode): Promise<SiteNode[]> => {
		const { id, component } = node;
		// It is no element: `addPageCss` gives its styles to the page.
		if (component === PAGE_BODY) return [];
		const info = own(components, component);
		const label = labelOfComponent(components, component);
		const place = { id, component, label, ...(mark !== undefined && { mark }) };
		if (body && component === BODY) return [{ ...place, props: {}, slots: { children: body } }];
		if (component === SHARED && !isShared) return readShared(node, place);
		// Visitors do not have to know.
		if (!info) return mark === undefined ? [] : [{ ...place, props: undefined, slots: {} }];
		const slots = await Promise.all(
			Object.keys(info.slots).map(async (slot) => [
				slot,
				(await Promise.all((own(node.slots ?? {}, slot) ?? []).map(read))).flat(),
			]),
		);
		const data: Record<string, unknown> = { ...node.props };
		const inherited = new Set(Object.keys(data).filter((prop) => isInherited(id, prop)));
		for (const [handle, source] of Object.entries(bindingsOf(node))) {
			const prop = info.fields.find((one) => one.handle === handle);
			const found = prop && (await supply(prop, source));
			const value = found && suppliedTo(prop, found.value);
			// Without a value from there the own one is shown.
			if (isEmpty(value) || typeError(prop!, value)) continue;
			data[handle] = value;
			if (found!.isInherited) inherited.add(handle);
			else inherited.delete(handle);
		}
		const props = await readProps(info.fields, { ...entry, data, inherited: [...inherited] });
		const look = await readStyles(node, info.styles);
		return [{ ...place, ...look, props, slots: Object.fromEntries(slots) }];
	};
	return (await Promise.all(nodes.map(read))).flat();
}

const withSheet = (
	nodes: SiteNode[],
	{ rules, variables }: PageSheet,
	mark?: string,
): SiteComposition => ({
	nodes,
	...(mark !== undefined && { mark }),
	...(rules.size > 0 && {
		css: [variablesCss(variables), ...rules].filter(Boolean).join('\n'),
	}),
});

async function fieldsOf({ root }: Project, entry: LiveValues): Promise<Field[]> {
	const handle = (entry as Partial<LiveEntry>).collection;
	const collection = (await listCollections(root)).find((one) => one.handle === handle);
	return collection ? (await readBlueprint(root, collection)).fields : [];
}

/** The field that holds the page. Another one in the same blueprint is only a part of it. */
const pageFieldOf = (fields: readonly Field[]) =>
	fields.find(({ type }) => type === 'visual_editor')?.handle;

/**
 * Elements of a page with values as components need them: pictures and links have addresses, a
 * formatted text is HTML. Values that no field describes stay in the file.
 */
export async function findComposition(
	project: Project,
	accounts: Accounts,
	entry: LiveValues,
	field: string,
	mark = isPreview() && !editsLayout() ? field : undefined,
	/** The look of the page comes together with that of the template then. */
	inLayout = false,
): Promise<SiteComposition> {
	const where = `The composition “${field}” of “${entry.data.title}”`;
	const nodes = readable(valueAt(entry.data, field), where) ?? [];
	const fields = await fieldsOf(project, entry);
	const isPage = pageFieldOf(fields) === field;
	const pageMark = isPage ? mark : undefined;
	if (nodes.length === 0) return { nodes: [], ...(pageMark !== undefined && { mark: pageMark }) };
	const isInherited = inheritedIn(entry, field.split('.')[0]!);
	const sheet = await openSheet(project);
	if (isPage && !inLayout) await addPageCss(project, entry, [nodes], sheet);
	const kind = { mark, isInherited, sheet };
	const found = await readNodes(project, accounts, entry, fields, nodes, kind);
	return withSheet(found, sheet, pageMark);
}

/**
 * The page of an entry in its template, with its own elements in the place of Body. Undefined when no
 * published template says how it looks: the site has its own markup then.
 */
export async function findLayout(
	project: Project,
	accounts: Accounts,
	entry: LiveEntry,
): Promise<SiteComposition | undefined> {
	const isSample = isPreviewed(entry);
	const template = isSample ? editedIn('templates') : undefined;
	const edited = template && nodesIn(template);
	const layout = edited ?? (await layoutOf(project.root, entry.collection, entry.data));
	const fields = await fieldsOf(project, entry);
	const editor = pageFieldOf(fields);
	const section = isSample ? editedIn('sections') : undefined;
	const sheet = await openSheet(project);
	if (section) {
		const own = editor && entry.data[editor];
		const all = [...(layout ?? []), ...(isComposition(own) ? own : [])];
		if (!sectionsIn(all).some((one) => one.section === section.handle)) {
			// No place on this page has it, so it is shown alone.
			const alone = { id: 'section', component: SHARED, props: { section: section.handle } };
			const kind = { mark: undefined, isInherited: () => false, sheet };
			return withSheet(await readNodes(project, accounts, entry, fields, [alone], kind), sheet);
		}
	}
	const nodes = layout && (readable(layout, 'A template') ?? []);
	if (!nodes) return undefined;
	const body: SiteComposition = editor
		? await findComposition(project, accounts, entry, editor, undefined, true)
		: { nodes: [] };
	const all = await readNodes(project, accounts, entry, fields, nodes, {
		mark: edited && 'editor',
		isInherited: () => false,
		body: body.nodes,
		sheet,
	});
	if (body.css) sheet.rules.add(body.css);
	const own = editor && entry.data[editor];
	await addPageCss(project, entry, [nodes, isComposition(own) ? own : []], sheet);
	return withSheet(all, sheet, edited ? 'editor' : body.mark);
}
