<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import File from '@lucide/svelte/icons/file';
	import Lock from '@lucide/svelte/icons/lock';
	import Search from '@lucide/svelte/icons/search';
	import SquareDashed from '@lucide/svelte/icons/square-dashed';
	import X from '@lucide/svelte/icons/x';
	import { tick, untrack, type Component, type Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import {
		partsOf,
		CHILDREN,
		labelOfNode,
		leftoversOf,
		own,
		type CompositionNode,
		PAGE_BODY,
	} from '../../composition.ts';
	import { labelFrom } from '../../blueprint-draft.ts';
	import type { CopyPerson } from '../../server/visual/copy-types.ts';
	import type { PageForm } from '../templates/template-form.svelte.ts';
	import ElementIcon from './ElementIcon.svelte';
	import type { Structure } from './structure.svelte.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import { presenceHere } from './presence.svelte.ts';
	import Face from '../ui/Face.svelte';
	import { count } from '../format.ts';
	import {
		editorsOf,
		elementOf,
		lookOf,
		type ElementLook,
		nodesOf,
		summaryOf,
		translationOf,
		type EditorField,
		pageBodyOf,
	} from './elements.ts';
	import Button from '../ui/Button.svelte';
	import Input from '../ui/Input.svelte';
	import LayerMenu from './LayerMenu.svelte';

	/** The elements of the page as a tree. */
	interface Props {
		form: PageForm;
		structure: Structure;
		title: string;
		/** The state of the translation has its name next to each element. */
		overlay?: boolean;
		/** Under the tree. */
		footer?: Snippet | undefined;
		selected: string | undefined;
		onselect: (path: string | undefined) => void;
	}
	let { form, structure, title, overlay = false, footer, selected, onselect }: Props = $props();

	interface Row {
		/** Path of the element. For a slot also its handle, after a slash. */
		key: string;
		/** What a click chooses. Undefined: nothing, so the settings of the entry are shown. */
		path: string | undefined;
		label: string;
		summary: string;
		look: ElementLook;
		level: number;
		hasInside: boolean;
		isNote: boolean;
		/** Of a slot. */
		slot?: string;
		isLocked?: boolean;
		/** The page itself: it is not moved, renamed or hidden. */
		isBody?: boolean;
	}
	const PAGE = '';
	const chosen = $derived(elementOf(form, selected));
	const editor = $derived(structure.fieldNear(selected));
	const closed = new SvelteSet<string>();
	let isSearching = $state(false);
	let query = $state('');
	const wanted = $derived(isSearching ? query.trim().toLowerCase() : '');

	function rowsOf(field: EditorField, nodes: CompositionNode[], level: number): Row[] {
		return nodes.flatMap((node): Row[] => {
			if (node.component === PAGE_BODY) return [];
			const path = `${field.handle}.${node.id}`;
			const info = own(field.components, node.component);
			// Slots that the component no longer has stay in the file and are not shown by the site.
			const lost = info ? leftoversOf(info, node).slots.map(([handle]) => handle) : [];
			const slots = Object.entries(info?.slots ?? {}).flatMap(([handle, { label }]): Row[] => {
				const inside = own(node.slots ?? {}, handle) ?? [];
				if (handle === CHILDREN) return rowsOf(field, inside, level + 1);
				// An empty slot is in the way until someone looks at the element itself.
				if (inside.length === 0 && chosen?.path !== path) return [];
				const key = `${path}/${handle}`;
				const rows = rowsOf(field, inside, level + 2);
				const text = inside.length > 0 ? label : `${label} · Empty`;
				if (wanted && rows.length === 0) return [];
				return [
					{ ...slotRow(key, path, text, level + 1, inside.length > 0), slot: handle },
					...(closed.has(key) && !wanted ? [] : rows),
				];
			});
			const label = labelOfNode(field.components, node);
			const summary = summaryOf(field, node, form.names);
			if (wanted && slots.length === 0 && !`${label} ${summary}`.toLowerCase().includes(wanted)) {
				return [];
			}
			const row: Row = {
				key: path,
				path,
				label,
				summary: lost.length > 0 ? `Not shown: ${lost.map(labelFrom).join(', ')}` : summary,
				look: lookOf(field.components, node.component),
				level,
				hasInside: slots.length > 0,
				isNote: false,
				isLocked: node.locked === true || structure.guarded.has(path),
			};
			return [row, ...(closed.has(path) && !wanted ? [] : slots)];
		});
	}
	const slotRow = (
		key: string,
		path: string,
		label: string,
		level: number,
		hasInside: boolean,
	): Row => ({
		key,
		path,
		label,
		summary: '',
		look: { icon: SquareDashed },
		level,
		hasInside,
		isNote: true,
	});

	const elements = $derived(
		editorsOf(form).flatMap((field): Row[] => {
			const body = pageBodyOf(form, field);
			if (!body) return rowsOf(field, nodesOf(form, field), 2);
			const inside = rowsOf(field, nodesOf(form, field), 3);
			const path = `${field.handle}.${body.id}`;
			const label = labelOfNode(field.components, body);
			if (wanted && inside.length === 0 && !label.toLowerCase().includes(wanted)) return [];
			const row: Row = {
				key: path,
				path,
				label,
				summary: '',
				look: lookOf(field.components, body.component),
				level: 2,
				hasInside: inside.length > 0,
				isNote: false,
				isBody: true,
			};
			return [row, ...(closed.has(path) && !wanted ? [] : inside)];
		}),
	);
	const page = $derived<Row>({
		key: PAGE,
		path: undefined,
		label: title,
		summary: '',
		look: { icon: File },
		level: 1,
		hasInside: elements.length > 0,
		isNote: false,
	});
	const rows = $derived([page, ...(closed.has(PAGE) && !wanted ? [] : elements)]);
	const current = $derived(chosen?.path ?? PAGE);
	/** The row that Tab comes to. */
	let active = $state(PAGE);
	const reachable = $derived(rows.some(({ key }) => key === active) ? active : PAGE);

	const items = new Map<string, HTMLElement>();
	const keep = (key: string) => (element: HTMLElement) => {
		items.set(key, element);
		return () => items.delete(key);
	};
	// The choice can come from the site, where a closed branch is of no concern.
	$effect(() => {
		const { path = PAGE, parents = [] } = chosen ?? {};
		untrack(() => {
			active = path;
			if (chosen) closed.delete(PAGE);
			for (const parent of parents) closed.delete(parent.path);
			for (const key of [...closed]) {
				if (parents.some((parent) => key.startsWith(`${parent.path}/`))) closed.delete(key);
			}
		});
		void tick().then(() => items.get(path)?.scrollIntoView({ block: 'nearest' }));
	});

	function toggle(key: string) {
		if (!closed.delete(key)) closed.add(key);
	}
	function focus(row: Row | undefined) {
		if (!row) return;
		active = row.key;
		void tick().then(() => items.get(row.key)?.focus());
	}
	// ——— Dragging ———

	/** The row with the line of the place, and on which side of it. */
	const mark = $derived.by(() => {
		const over = structure.drag?.over;
		if (!over) return undefined;
		const { path = PAGE, side, place } = over;
		if (side === 'inside') {
			return { key: place.slot === CHILDREN ? path : `${path}/${place.slot}`, side };
		}
		const start = rows.findIndex(({ key }) => key === path);
		if (side === 'before' || start < 0) return { key: path, side };
		// Below everything that is inside.
		const next = rows.findIndex(({ level }, index) => index > start && level <= rows[start]!.level);
		return { key: rows.at(next < 0 ? -1 : next - 1)!.key, side, level: rows[start]!.level };
	});
	function ondragover(event: DragEvent & { currentTarget: HTMLElement }, row: Row) {
		if (!structure.drag) return;
		event.preventDefault();
		const { top, height } = event.currentTarget.getBoundingClientRect();
		if (row.path === undefined || row.isBody)
			structure.aim(undefined, { slot: CHILDREN }, 'inside');
		else if (row.slot) {
			const { id } = partsOf(row.path);
			structure.aim(row.path, { parent: id, slot: row.slot }, 'inside');
		} else structure.aimAt(row.path, (event.clientY - top) / height);
	}
	/** Someone else has one of the elements in their hands. */
	const carried = $derived(form.people.filter(({ moving }) => moving !== undefined));

	const presence = presenceHere();
	/** By row: what others have chosen. In a closed branch it is the row that hides it. */
	const others = $derived.by(() => {
		const found = new Map<string, CopyPerson[]>();
		const keys = new Set(rows.map(({ key }) => key));
		for (const { person, spot } of presence?.chosen ?? []) {
			const element = elementOf(form, spot);
			if (!element) continue;
			const around = [...element.parents.map(({ path }) => path), element.path];
			const key = around.findLast((path) => keys.has(path)) ?? PAGE;
			found.set(key, [...(found.get(key) ?? []), person]);
		}
		return found;
	});

	function openMenu(row: HTMLElement) {
		const button = row.querySelector<HTMLElement>('[data-menu]');
		button?.focus();
		button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
	}
	function onkeydown(event: KeyboardEvent & { currentTarget: HTMLElement }, row: Row) {
		// The name of the layer and its buttons have keys of their own.
		if (event.target !== event.currentTarget) return;
		const { key, code, ctrlKey: ctrl, metaKey: meta, shiftKey: shift } = event;
		const element = row.isNote ? undefined : row.path;
		if (!event.altKey && structure.press({ key, code, ctrl, meta, shift }, element)) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		const mayArrange = structure.mayArrange(structure.fieldNear(row.path));
		if (key === 'ContextMenu' || (key === 'F10' && shift)) {
			event.preventDefault();
			if (element) openMenu(event.currentTarget);
			return;
		}
		const index = rows.indexOf(row);
		const isOpen = row.hasInside && !closed.has(row.key);
		const parent = () => rows.slice(0, index).findLast(({ level }) => level < row.level);
		const actions: Record<string, () => void> = {
			ArrowDown: () => focus(rows[index + 1]),
			ArrowUp: () => focus(rows[index - 1]),
			Home: () => focus(rows[0]),
			End: () => focus(rows.at(-1)),
			ArrowRight: () => {
				if (isOpen) focus(rows[index + 1]);
				else if (row.hasInside) toggle(row.key);
			},
			ArrowLeft: () => (isOpen ? toggle(row.key) : focus(parent())),
			Enter: () => {
				onselect(row.path);
				if (element && mayArrange && !row.isBody) structure.renaming = element;
			},
			' ': () => onselect(row.path),
		};
		const action = Object.hasOwn(actions, event.key) ? actions[event.key] : undefined;
		if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
		event.preventDefault();
		event.stopPropagation();
		action();
	}
</script>

<section
	class="flex min-h-0 flex-col border-r bg-card text-card-foreground"
	aria-labelledby="layers"
	data-layers
>
	<div class="flex h-15 shrink-0 items-center justify-between gap-2 border-b px-3">
		<h2 id="layers" class="text-base font-bold">Layers</h2>
		<Button
			variant="ghost"
			size="icon"
			aria-label={isSearching ? 'Close search' : 'Search layers'}
			onclick={() => {
				isSearching = !isSearching;
				query = '';
			}}
		>
			{#if isSearching}<X aria-hidden="true" />{:else}<Search aria-hidden="true" />{/if}
		</Button>
	</div>
	{#if isSearching}
		<div class="border-b p-2">
			<!-- svelte-ignore a11y_autofocus -->
			<Input
				type="search"
				class="w-full"
				aria-label="Search layers"
				placeholder="Search layers"
				autofocus
				bind:value={query}
			/>
		</div>
	{/if}
	<div role="tree" aria-labelledby="layers" class="min-h-0 flex-1 overflow-y-auto">
		{#each rows as row (row.key)}
			{const isPage = $derived(row.key === PAGE)}
			{const isChosen = $derived(!row.isNote && row.key === current)}
			{const isOpen = $derived(!closed.has(row.key) || wanted !== '')}
			{const element = $derived(isPage || row.isNote ? undefined : elementOf(form, row.path))}
			{const mayArrange = $derived(element && !row.isBody && structure.mayArrange(element.field))}
			{const holder = $derived(element && structure.holderOf(element.path))}
			{const here = $derived(row.isNote ? [] : (others.get(row.key) ?? []))}
			{const isHidden = $derived(element && structure.hidden.has(element.path))}
			{const translation = $derived(element && translationOf(form, element.path))}
			{const isIssue = $derived(['missing', 'outdated'].includes(translation?.state ?? ''))}
			{const line = $derived(mark?.key === row.key ? mark : undefined)}
			<div
				{@attach keep(row.key)}
				id={row.isNote ? undefined : `layer-${row.key}`}
				role="treeitem"
				aria-level={row.level}
				aria-selected={isChosen}
				aria-expanded={row.hasInside ? isOpen : undefined}
				aria-label={[
					row.label,
					row.summary,
					translation?.label,
					row.isLocked && 'locked',
					isHidden && 'hidden in your editor',
					here.length > 0 && `also here: ${here.map(({ name }) => name).join(', ')}`,
				]
					.filter(Boolean)
					.join(', ')}
				title={row.summary || undefined}
				tabindex={row.key === reachable ? 0 : -1}
				style:padding-left="calc({row.level - 1} * var(--spacing) * 2 + var(--spacing) * {isPage
					? 3
					: 2})"
				class={[
					'group relative flex cursor-pointer items-center gap-2 border-l-2 pr-3 font-medium hover:bg-muted focus-visible:-outline-offset-2',
					isPage ? 'h-11' : 'h-9',
					isChosen
						? 'border-brand-secondary bg-muted font-bold text-brand-secondary'
						: 'border-transparent',
					(row.isNote || isHidden) && 'text-muted-foreground',
					holder && 'border-brand-secondary! bg-muted font-bold text-brand-secondary',
					structure.drag?.branch.has(row.path ?? '') && 'opacity-40',
					line?.side === 'inside' && 'outline-2 -outline-offset-2 outline-primary outline-dashed',
				]}
				onclick={() => onselect(row.path)}
				onkeydown={(event) => onkeydown(event, row)}
				oncontextmenu={(event) => {
					if (!mayArrange) return;
					event.preventDefault();
					openMenu(event.currentTarget);
				}}
				draggable={mayArrange && structure.renaming !== row.path}
				ondragstart={(event) => {
					if (!structure.start({ path: row.path! }, selected)) return event.preventDefault();
					// Firefox starts a drag only with data.
					event.dataTransfer?.setData('text/plain', row.label);
				}}
				ondragend={structure.cancel}
				ondragover={(event) => ondragover(event, row)}
				ondrop={(event) => {
					if (!structure.drag) return;
					event.preventDefault();
					structure.drop();
				}}
			>
				{#if line && line.side !== 'inside'}
					<span
						data-drop={line.side}
						class={[
							'pointer-events-none absolute right-0 z-1 h-0.5 bg-primary',
							line.side === 'before' ? '-top-px' : '-bottom-px',
						]}
						style:left="calc({(line.level ?? row.level) - 1} * var(--spacing) * 2)"
						aria-hidden="true"
					></span>
				{/if}
				{#if !isPage}
					<!-- The keyboard has the arrows for it. -->
					<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
					<span
						class="flex h-full w-3 shrink-0 items-center text-muted-foreground"
						aria-hidden="true"
						onclick={(event) => {
							if (!row.hasInside) return;
							event.stopPropagation();
							toggle(row.key);
						}}
					>
						{#if row.hasInside}
							{#if isOpen}<ChevronDown class="size-3" />{:else}<ChevronRight class="size-3" />{/if}
						{/if}
					</span>
				{/if}
				<ElementIcon
					look={row.look}
					class={['size-4 shrink-0', !isChosen && 'text-muted-foreground']}
				/>
				{#if element && structure.renaming === element.path}
					<Input
						class="h-7! w-full min-w-0"
						aria-label="Name of the layer"
						maxlength={100}
						value={row.label}
						bind:ref={() => null as HTMLInputElement | null, (input) => input?.focus()}
						onfocus={(event) => event.currentTarget.select()}
						onclick={(event) => event.stopPropagation()}
						onblur={(event) => {
							if (structure.renaming === element.path) {
								structure.rename(element.path, event.currentTarget.value);
							}
						}}
						onkeydown={(event) => {
							event.stopPropagation();
							if (event.isComposing) return;
							if (event.key === 'Enter') {
								event.preventDefault();
								structure.rename(element.path, event.currentTarget.value);
							} else if (event.key === 'Escape') {
								structure.renaming = undefined;
								structure.focusLayer(element.path);
							}
						}}
					/>
				{:else}
					<!-- The keyboard has Enter for it. -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<span
						class="min-w-0 flex-1 truncate"
						ondblclick={() => {
							if (element && mayArrange) structure.renaming = element.path;
						}}
					>
						{row.label}{#if overlay && translation}{` · ${translation.label}`}{/if}
					</span>
					{#if translation && (overlay || isIssue)}
						{const State = $derived(translation.icon)}
						<span
							title={translation.label}
							class={['shrink-0', !isIssue && 'text-muted-foreground']}
						>
							<State class="size-3.5" aria-hidden="true" />
						</span>
					{/if}
					{#each here.slice(0, 3) as person (person.client)}
						<Face {person} size="size-5" title="{person.name} is here" />
					{/each}
					{#if row.isLocked}<Lock class="size-3.5 shrink-0" aria-hidden="true" />{/if}
					{#if element && !row.isBody}
						<button
							type="button"
							tabindex="-1"
							aria-label={isHidden
								? `Show ${row.label} in my editor`
								: `Hide ${row.label} in my editor`}
							title={isHidden ? 'Show in my editor' : 'Hide in my editor'}
							class={[
								'flex h-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden text-muted-foreground group-focus-within:w-6 group-hover:w-6 hover:text-foreground',
								isHidden ? 'w-6' : 'w-0',
							]}
							onclick={(event) => {
								event.stopPropagation();
								structure.toggleHidden(element.path);
							}}
						>
							{#if isHidden}<EyeOff class="size-4" />{:else}<Eye class="size-4" />{/if}
						</button>
					{/if}
					{#if element && mayArrange}<LayerMenu {form} {element} {structure} />{/if}
				{/if}
			</div>
		{/each}
	</div>
	{#if elements.every(({ isBody }) => isBody)}
		<p class="flex-1 p-3 text-muted-foreground" role="status">
			{wanted ? 'No layers match.' : 'No elements yet.'}
		</p>
	{/if}
	{#if overlay && form.isTranslation}
		<div class="flex flex-col items-start gap-2 border-t p-3">
			<p role="status">
				{form.todo.length > 0
					? `${count(form.todo.length, 'issue')} to look at`
					: `Up to date with ${form.originName}`}
			</p>
			{#if form.todo.length > 0}
				<Button variant="outline" size="sm" onclick={() => form.nextIssue(selected)}>
					Go to next issue
				</Button>
			{/if}
		</div>
	{/if}
	{#if structure.mayCustomize(editor)}
		<div class="flex flex-col items-start gap-2 border-t p-3">
			<p class="text-muted-foreground">The layout follows {form.originName}.</p>
			<Button variant="outline" size="sm" onclick={() => (structure.customizing = editor)}>
				Customize layout
			</Button>
		</div>
	{:else if structure.mayRestore(editor)}
		<div class="flex flex-col items-start gap-2 border-t p-3">
			<p class="text-muted-foreground">{localeName(form.locale)} has its own layout.</p>
			<Button variant="outline" size="sm" onclick={() => (structure.restoring = editor)}>
				Restore inherited layout
			</Button>
		</div>
	{/if}
	{@render footer?.()}
	{#if structure.drag?.refused}
		<p class="border-t bg-warning-subtle p-3 text-warning-subtle-foreground" role="status">
			{structure.drag.refused}.
		</p>
	{/if}
	{#each carried as { name, moving }, index (index)}
		<p class="border-t p-3 text-muted-foreground" role="status">
			{name} is moving {form.labelOf(moving!)}. You can still edit its content.
		</p>
	{/each}
</section>
