import { assetUses, defaultAlt } from '../../asset-types.ts';
import {
	addressMisfit,
	bindingsOf,
	fileMisfit,
	ITEM_ADDRESS,
	ITEM_EXCERPT,
	searchFields,
	misfit,
	suppliedTo,
	type Source,
} from '../../bindings.ts';
import {
	BODY,
	CHILDREN,
	COLLECTION_LIST,
	EMPTY_SLOT,
	compositionProblem,
	fitsInCard,
	hasPages,
	isComposition,
	isSearchList,
	labelOfComponent,
	own,
	SEARCH,
	sectionsIn,
	SHARED,
	withBody,
	type Components,
	type CompositionNode,
	PAGE_BODY,
	pageBodyIn,
} from '../../composition.ts';
import { entryId } from '../../relations.ts';
import { listTexts, numbersOf, PAGE_PARAM, QUERY_PARAM } from '../../list-pages.ts';
import type { SiteComposition, SiteNode, SitePages } from '../../site/composition.ts';
import { isValues, valueAt } from '../../structure.ts';
import type { StyleProperty } from '../../style-properties.ts';
import { entriesOf, partMark } from '../../styles.ts';
import type { Variable } from '../../theme.ts';
import { findAssets } from '../assets/assets.ts';
import type { AccountSource } from '../access/access-types.ts';
import { isEmpty, typeError } from '../blueprints/field-checks.ts';
import { readBlueprint, readGlobalBlueprint, seoTabFields } from '../blueprints/blueprint-read.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import { listCollections } from '../storage/collections.ts';
import { componentsOf } from './components.ts';
import {
	listKey,
	listPageOf,
	queryAt,
	resultsOf,
	sectionScope,
	shownLayout,
	TEMPLATE_SCOPE,
} from './list-pages.ts';
import { originOf } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { type LiveEntry, type LiveValues } from '../content/live-entries.ts';
import { findGlobal } from '../globals/globals.ts';
import { findMenu } from '../navigation/menus.ts';
import {
	demoIn,
	editedIn,
	hidesGlobals,
	isPreview,
	isPreviewed,
	nodesIn,
	withPreview,
} from './preview-request.ts';
import { findFiles, findImages, findRichText } from '../assets/public-assets.ts';
import { countPages, listCards, type Cards } from '../content/entry-cards.ts';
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
import { findSection } from '../templates/templates.ts';
import { textIn } from '../search/search-text.ts';
import type { ExcerptPart } from '../search/site-search-types.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Templates');

type Accounts = AccountSource;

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
				return findRichText(project, one, handle);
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

/** One card of a Collection List. */
interface Card extends Omit<Cards, 'entries'> {
	entry: LiveEntry;
	/** People edit the first one, and the others repeat it. */
	isRepeat: boolean;
	/** In a list of search results. */
	excerpt?: ExcerptPart[];
}
interface ShownCards extends Omit<Cards, 'entries'> {
	cards: { key: string; entry: LiveEntry; excerpt?: ExcerptPart[] }[];
	pages: number;
	/** In the place of the cards. */
	message?: keyof typeof listTexts;
}
/** Undefined while no collection is chosen. */
async function cardsOf(
	project: Project,
	node: CompositionNode,
	entry: LiveValues,
	page: number,
): Promise<ShownCards | undefined> {
	if (!isSearchList(node)) {
		const found = await listCards(project, node.props, entry, page);
		if (!found) return undefined;
		const cards = found.entries.map((entry) => ({ key: entry.key, entry }));
		const pages = hasPages(node) ? await countPages(project, node.props, entry) : 1;
		return { ...found, cards, pages };
	}
	const { status, query, results, pages } = await resultsOf(node.props, entry, page);
	const messages = {
		asked: 'search_prompt',
		found: 'search_empty',
		preparing: 'search_preparing',
		limited: 'search_limited',
	} as const;
	return {
		fields: searchFields,
		hasPages: true,
		pages,
		// Without a query it is a sample, and a canvas without one says what to do.
		...(results.length === 0 && (query || status !== 'found') && { message: messages[status] }),
		// A card has nothing else: the entries are of several collections.
		cards: results.map(({ entry, title, excerpt }) => ({
			key: entryId(entry.collection, entry.key),
			entry: {
				...entry,
				data: { title, [ITEM_EXCERPT]: excerpt.map(({ text }) => text).join('') },
				inherited: [],
			},
			excerpt,
		})),
	};
}

/** Reads the sources of properties. Undefined when there is nothing to show. */
function supplier(project: Project, entry: LiveValues, entryFields: readonly Field[]) {
	const { root } = project;
	return async (prop: Field, source: Source, card?: Card): Promise<Supplied | undefined> => {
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
		if ('item' in source) {
			if (source.item !== ITEM_ADDRESS) {
				return card && take(card.fields, source.item, card.entry);
			}
			if (!card?.hasPages || addressMisfit(prop)) return undefined;
			const { collection, key } = card.entry;
			return { value: [{ entry: entryId(collection, key) }], isInherited: false };
		}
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

/** A text of a list, which a binding can give too. */
async function listTextOf(
	supply: ReturnType<typeof supplier>,
	components: Components,
	node: CompositionNode,
	handle: keyof typeof listTexts,
): Promise<string> {
	const prop = own(components, COLLECTION_LIST)!.fields.find((one) => one.handle === handle)!;
	const source = own(bindingsOf(node), handle);
	const given = source && suppliedTo(prop, (await supply(prop, source))?.value);
	const value = [given, node.props?.[handle]].find(
		(one) => typeof one === 'string' && one.trim() !== '',
	);
	return (value as string | undefined) ?? listTexts[handle];
}
/** Texts of the links between pages. */
async function pageTextsOf(
	supply: ReturnType<typeof supplier>,
	components: Components,
	node: CompositionNode,
) {
	const read = (handle: keyof typeof listTexts) => listTextOf(supply, components, node, handle);
	return {
		previous: await read('previous'),
		next: await read('next'),
		name: await read('page_name'),
	};
}

/** The page of the list that the address names, for the title and the canonical address. */
export async function findListPage(project: Project, entry: LiveValues) {
	const { list, number = 1 } = (await listPageOf(project, entry)) ?? {};
	if (!list || number === 1) return undefined;
	const supply = supplier(project, entry, await fieldsOf(project, entry));
	return { number, name: (await pageTextsOf(supply, componentsOf(project.root), list.node)).name };
}

interface Kind {
	/** Where the elements are kept, see `listKey`. */
	scope: string;
	/** The page has nothing but a shared section, so its list is the one with pages. */
	isAlone?: boolean;
	/** Set for elements that the person edits now. */
	mark: string | undefined;
	/** The value of the element was written in the origin locale. */
	isInherited: (id: string, prop: string) => boolean;
	/** What stands in the place of Body. */
	body?: SiteNode[];
	/** The elements are of a shared section, which has no others inside. */
	isShared?: boolean;
	/** For the search: `props` are only the text of the element, see `findPageText`. */
	isForText?: boolean | undefined;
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
	{ scope, isAlone, mark, isInherited, body, isShared, isForText, sheet }: Kind,
): Promise<SiteNode[]> {
	const components = body ? withBody(componentsOf(project.root)) : componentsOf(project.root);
	const readProps = reader(project, accounts);
	const supply = supplier(project, entry, entryFields);
	/**
	 * Classes for the parts of the element. In the editor every part has a mark too. A card that
	 * repeats the first one has the same rules, so they stand in the CSS once.
	 */
	const readStyles = async (
		node: CompositionNode,
		parts: Record<string, string>,
		isRepeat: boolean,
	) => {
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
				mark !== undefined && !isRepeat && partMark(id, part),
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
			scope: sectionScope(section, variant),
			...(isAlone && { isAlone }),
			mark: edit && 'editor',
			isInherited: () => false,
			isShared: true,
			isForText,
			sheet,
		});
		const shown = { ...place, props: {}, slots: { children } };
		// The form of a global set finds the part of the page by the name of its section.
		return [editedIn('globals') ? { ...shown, section } : shown];
	};
	/** Which entries a list shows, and links to the others. */
	const readList = async (
		node: CompositionNode,
	): Promise<{ found: ShownCards | undefined; pages?: SitePages }> => {
		const here = hasPages(node) ? await listPageOf(project, entry) : undefined;
		if (!here || !(isAlone || here.list?.key === listKey(scope, node.id))) {
			return { found: await cardsOf(project, node, entry, 1) };
		}
		const { number: page = 1, pathname, query } = here;
		const found = await cardsOf(project, node, entry, page);
		const total = found?.pages ?? 1;
		if (total === 1) return { found };
		const { previous, next, name } = await pageTextsOf(supply, components, node);
		const address = withPreview(pathname);
		const hrefOf = (number: number) => {
			const params = new URLSearchParams({
				...(query !== null && { [QUERY_PARAM]: query }),
				...(number > 1 && { [PAGE_PARAM]: String(number) }),
			});
			if (params.size === 0) return address;
			return `${address}${address.includes('?') ? '&' : '?'}${params}`;
		};
		return {
			found,
			pages: {
				name,
				...(page > 1 && { previous: { href: hrefOf(page - 1), label: previous } }),
				...(page < total && { next: { href: hrefOf(page + 1), label: next } }),
				numbers: numbersOf(page, total).map((number) =>
					number === undefined
						? undefined
						: { number, href: hrefOf(number), isCurrent: number === page },
				),
			},
		};
	};
	const read = async (node: CompositionNode, card?: Card): Promise<SiteNode[]> => {
		const { id, component } = node;
		// Only a file edited by hand can have it: the server does not take it.
		if (card !== undefined && !fitsInCard(component)) return [];
		const isRepeat = card?.isRepeat ?? false;
		const shownMark = isRepeat ? undefined : mark;
		// It is no element: `addPageCss` gives its styles to the page.
		if (component === PAGE_BODY) return [];
		const info = own(components, component);
		const label = labelOfComponent(components, component);
		const place = { id, component, label, ...(shownMark !== undefined && { mark: shownMark }) };
		if (body && component === BODY) return [{ ...place, props: {}, slots: { children: body } }];
		if (component === SHARED && !isShared) return readShared(node, place);
		// Visitors do not have to know.
		if (!info) return shownMark === undefined ? [] : [{ ...place, props: undefined, slots: {} }];
		const readSlot = async (slot: string, card?: Card) =>
			(await Promise.all((own(node.slots ?? {}, slot) ?? []).map((one) => read(one, card)))).flat();
		// Cards tell about other entries, which are found by themselves, and a form about its answers.
		if (isForText && [COLLECTION_LIST, 'form', SEARCH].includes(component)) return [];
		if (component === COLLECTION_LIST) {
			const { found, pages } = await readList(node);
			const cards = await Promise.all(
				(found?.cards ?? []).map(async ({ key, ...card }, index) => ({
					key,
					nodes: await readSlot(CHILDREN, { ...found!, ...card, isRepeat: index > 0 }),
				})),
			);
			const { message } = found ?? {};
			// Only an answer can be empty. A person who edits the page can look at it at any time.
			const isEmptyList =
				cards.length === 0 && (message === undefined || message === 'search_empty');
			const instead =
				found && (isEmptyList || mark !== undefined) ? await readSlot(EMPTY_SLOT) : [];
			const says =
				message && !(isEmptyList && instead.length > 0)
					? await listTextOf(supply, components, node, message)
					: undefined;
			// Without all of it nothing is left of the list, and the editor says why.
			if (
				mark === undefined &&
				instead.length === 0 &&
				says === undefined &&
				!cards.some(({ nodes }) => nodes.length > 0)
			) {
				return [];
			}
			const look = await readStyles(node, info.styles, false);
			return [
				{
					...place,
					...look,
					props: {},
					slots: instead.length > 0 ? { [EMPTY_SLOT]: instead } : {},
					...(found && { cards }),
					...(says !== undefined && { message: says }),
					...(mark !== undefined && isSearchList(node) && { isSearch: true }),
					...(pages && { pages }),
				},
			];
		}
		const slots = await Promise.all(
			Object.keys(info.slots).map(async (slot) => [slot, await readSlot(slot, card)]),
		);
		const data: Record<string, unknown> = { ...node.props };
		const inherited = new Set(Object.keys(data).filter((prop) => isInherited(id, prop)));
		const excerpts: NonNullable<SiteNode['excerpts']> = {};
		for (const [handle, source] of Object.entries(bindingsOf(node))) {
			// Nothing tells the search that the text of a file changed.
			if (isForText && 'file' in source) continue;
			const prop = info.fields.find((one) => one.handle === handle);
			const found = prop && (await supply(prop, source, card));
			const value = found && suppliedTo(prop, found.value);
			// Without a value from there the own one is shown.
			if (isEmpty(value) || typeError(prop!, value)) continue;
			data[handle] = value;
			if ('item' in source && source.item === ITEM_EXCERPT && card?.excerpt) {
				excerpts[handle] = card.excerpt;
			}
			if (found!.isInherited) inherited.add(handle);
			else inherited.delete(handle);
		}
		const values = { ...entry, data, inherited: [...inherited] };
		if (isForText) {
			return [
				{
					...place,
					props: { text: await textIn(project, info.fields, values) },
					slots: Object.fromEntries(slots),
				},
			];
		}
		const props = await readProps(info.fields, values);
		if (component === SEARCH) {
			const { href } = (props.page ?? {}) as { href?: string };
			// Without a page to open visitors have no use for it, and the editor says so.
			if (href === undefined && shownMark === undefined) return [];
			if (href !== undefined) props.query = queryAt(href);
		}
		const look = await readStyles(node, info.styles, isRepeat);
		return [
			{
				...place,
				...look,
				props,
				slots: Object.fromEntries(slots),
				...(Object.keys(excerpts).length > 0 && { excerpts }),
			},
		];
	};
	return (await Promise.all(nodes.map((node) => read(node)))).flat();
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

/** One component with trial values, on a page with nothing else. Undefined on every other page. */
async function findDemo(
	project: Project,
	accounts: Accounts,
	entry: LiveValues,
): Promise<SiteComposition | undefined> {
	const demo = demoIn();
	if (!demo || !isPreviewed(entry as LiveEntry)) return undefined;
	const sheet = await openSheet(project);
	await addPageCss(project, entry, [], sheet);
	const nodes = await readNodes(project, accounts, entry, [], demo, {
		scope: 'demo',
		mark: 'editor',
		isInherited: () => false,
		sheet,
	});
	return { ...withSheet(nodes, sheet), isDemo: true };
}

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
	isForText = false,
): Promise<SiteComposition> {
	const demo = await findDemo(project, accounts, entry);
	if (demo) return demo;
	const where = `The composition “${field}” of “${entry.data.title}”`;
	const nodes = readable(valueAt(entry.data, field), where) ?? [];
	const fields = await fieldsOf(project, entry);
	const isPage = pageFieldOf(fields) === field;
	const pageMark = isPage ? mark : undefined;
	if (nodes.length === 0) return { nodes: [], ...(pageMark !== undefined && { mark: pageMark }) };
	const isInherited = inheritedIn(entry, field.split('.')[0]!);
	const sheet = await openSheet(project);
	if (isPage && !inLayout) await addPageCss(project, entry, [nodes], sheet);
	const kind = { scope: field, mark, isInherited, isForText, sheet };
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
	isForText = false,
): Promise<SiteComposition | undefined> {
	const demo = await findDemo(project, accounts, entry);
	if (demo) return demo;
	const isSample = isPreviewed(entry);
	const template = isSample ? editedIn('templates') : undefined;
	const edited = template && nodesIn(template);
	const layout = await shownLayout(project, entry);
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
			const kind = {
				scope: TEMPLATE_SCOPE,
				isAlone: true,
				mark: undefined,
				isInherited: () => false,
				sheet,
			};
			return withSheet(await readNodes(project, accounts, entry, fields, [alone], kind), sheet);
		}
	}
	const nodes = layout && (readable(layout, 'A template') ?? []);
	if (!nodes) return undefined;
	const body: SiteComposition = editor
		? await findComposition(project, accounts, entry, editor, undefined, true, isForText)
		: { nodes: [] };
	const all = await readNodes(project, accounts, entry, fields, nodes, {
		scope: TEMPLATE_SCOPE,
		mark: edited && 'editor',
		isInherited: () => false,
		body: body.nodes,
		isForText,
		sheet,
	});
	if (body.css) sheet.rules.add(body.css);
	const own = editor && entry.data[editor];
	await addPageCss(project, entry, [nodes, isComposition(own) ? own : []], sheet);
	return withSheet(all, sheet, edited ? 'editor' : body.mark);
}

const textsOf = (nodes: readonly SiteNode[]): string[] =>
	nodes.flatMap(({ props, slots }) => [
		typeof props?.text === 'string' ? props.text : '',
		...Object.values(slots).flatMap(textsOf),
	]);
/** The search has them elsewhere, or a page does not show them. */
const notInText = () => new Set(['title', 'slug', ...seoTabFields().map(({ handle }) => handle)]);

/**
 * What visitors read on the page of an entry besides its title. Without a template the site has its
 * own markup, and then it is the text of all fields that the form shows.
 */
export async function findPageText(project: Project, entry: LiveEntry): Promise<string> {
	const nobody: Accounts = { account: () => undefined };
	const layout = await findLayout(project, nobody, entry, true);
	if (layout) return textsOf(layout.nodes).filter(Boolean).join('\n');
	const collection = (await listCollections(project.root)).find(
		({ handle }) => handle === entry.collection,
	);
	if (!collection) return '';
	const { fields, tabs } = await readBlueprint(project.root, collection);
	const others = notInText();
	return textIn(
		project,
		fields.filter(({ handle }) => !others.has(handle)),
		entry,
		{
			tabs,
			skipsHidden: true,
			readElements: async (path) => {
				const { nodes } = await findComposition(
					project,
					nobody,
					entry,
					path,
					undefined,
					false,
					true,
				);
				return textsOf(nodes).filter(Boolean).join('\n');
			},
		},
	);
}
