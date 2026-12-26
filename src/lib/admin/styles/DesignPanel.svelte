<script lang="ts" module>
	import { SvelteSet } from 'svelte/reactivity';

	/** Groups that the person has closed. The same for every element. */
	const closed = new SvelteSet<string>(['position', 'transform']);
</script>

<script lang="ts">
	import AlignHorizontalJustifyCenter from '@lucide/svelte/icons/align-horizontal-justify-center';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Search from '@lucide/svelte/icons/search';
	import { toast } from 'svelte-sonner';
	import { ANY_CONTAINER, assetTypes, isImage } from '../../asset-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { propertiesOf, styleGroups, type StyleRow } from '../../style-properties.ts';
	import { entriesOf, isState, states, type StyleEntry } from '../../styles.ts';
	import type { CanvasView } from '../visual/canvas-view.svelte.ts';
	import { Design } from './design.svelte.ts';
	import type { ChosenElement } from '../visual/elements.ts';
	import { count } from '../format.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import type { Structure } from '../visual/structure.svelte.ts';
	import { isUseful } from './style-values.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import DropdownMenu from '../ui/DropdownMenu.svelte';
	import SearchInput from '../ui/SearchInput.svelte';
	import Select from '../ui/Select.svelte';
	import ChooseAssets from '../assets/ChooseAssets.svelte';
	import CreateClass from './CreateClass.svelte';
	import CssDialog from './CssDialog.svelte';
	import StyleAlign from './StyleAlign.svelte';
	import StyleGrid from './StyleGrid.svelte';
	import StyleOverrides from './StyleOverrides.svelte';
	import StyleRowLine from './StyleRow.svelte';
	import StyleScope from './StyleScope.svelte';
	import StyleSpacing from './StyleSpacing.svelte';
	import StyleTargets from './StyleTargets.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';

	/** How the element looks, for the width on the canvas. The parent makes a new one for each. */
	interface Props {
		view: CanvasView;
		structure: Structure;
		shared: SharedStyles;
		element: ChosenElement;
		files: Record<string, AssetRow>;
		onfiles: (rows: AssetRow[]) => void;
		seesLibrary: boolean;
		readonly: boolean;
		/** Names of the languages, when the page has the layout of the origin and a look of its own. */
		languages: { own: string; origin: string } | undefined;
	}
	let {
		view,
		structure,
		shared,
		element,
		files,
		onfiles,
		seesLibrary,
		readonly: isFixed,
		languages,
	}: Props = $props();

	const design = new Design({
		get view() {
			return view;
		},
		get structure() {
			return structure;
		},
		get shared() {
			return shared;
		},
		get element() {
			return element;
		},
		get files() {
			return files;
		},
		get isFixed() {
			return isFixed;
		},
		get languages() {
			return languages;
		},
	});
	const parts = $derived(design.parts);
	const part = $derived(design.part);
	const at = $derived(design.at);
	const breakpoint = $derived(design.breakpoint);
	const width = $derived(design.width);
	const stateLabel = $derived(design.stateLabel);
	const applied = $derived(design.applied);
	const edit = $derived(design.edit);
	const scopeTitle = $derived(design.scopeTitle);
	const readonly = $derived(design.readonly);
	const styles = $derived(design.styles);
	const ownCount = $derived(design.ownCount);
	const entries = $derived(design.entries);
	const here = $derived(design.here);
	const { show, set, reset } = design;

	/** Name of the class that is made. Empty: the person has not typed one. */
	let creating = $state<string>();
	let inspecting = $state(false);

	// ——— The list ———

	let isSearching = $state(false);
	let search = $state('');
	const words = $derived(search.trim().toLowerCase());
	/** Groups where the person has asked for everything. */
	const full = new SvelteSet<string>();
	const isOwn = (row: StyleRow) =>
		here.some(
			({ property, value }) =>
				propertiesOf(row).includes(property) &&
				(!row.isShared || row.options!.some((option) => option.value === value)),
		);
	/** What a grid does with its columns is rare: its elements are what people move. */
	const isAdvanced = (row: StyleRow) =>
		row.id === 'layout-inline-display'
			? !design.look?.display.startsWith('inline')
			: (row.advanced ?? (row.id === 'layout-justify' && !!design.look?.display.endsWith('grid')));

	/** What stands on a line of the panel. A search shows each property alone. */
	type Block =
		| { kind: 'row'; row: StyleRow }
		| { kind: 'half'; rows: StyleRow[] }
		| { kind: 'grid' }
		| { kind: 'align'; align: StyleRow; justify: StyleRow }
		| { kind: 'spacing'; padding: StyleRow; margin: StyleRow };
	function blocksOf(rows: StyleRow[]): Block[] {
		const blocks: Block[] = [];
		const left = [...rows];
		const take = (id: string) => {
			const index = left.findIndex((row) => row.id === id);
			return index < 0 ? undefined : left.splice(index, 1)[0];
		};
		while (left.length > 0) {
			const row = left.shift()!;
			if (row.id === 'layout-columns' && take('layout-rows')) blocks.push({ kind: 'grid' });
			else if (row.id === 'layout-alignment') {
				const justify = take('layout-justify-items') ?? take('layout-justify');
				blocks.push(justify ? { kind: 'align', align: row, justify } : { kind: 'row', row });
			} else if (row.id === 'spacing-padding') {
				const margin = take('spacing-margin');
				blocks.push(margin ? { kind: 'spacing', padding: row, margin } : { kind: 'row', row });
			} else if (row.isHalf) {
				const last = blocks.at(-1);
				if (last?.kind === 'half' && last.rows.length === 1) last.rows.push(row);
				else blocks.push({ kind: 'half', rows: [row] });
			} else blocks.push({ kind: 'row', row });
		}
		return blocks;
	}
	const groups = $derived(
		styleGroups.flatMap((group) => {
			const useful = group.rows.filter(
				(row) =>
					words !== '' ||
					isUseful(row.needs, design.look ?? undefined) ||
					(isOwn(row) && !(row.id === 'layout-justify-items' && !!design.look)),
			);
			const rows = useful.filter((row) =>
				words === ''
					? !isAdvanced(row) || full.has(group.handle) || isOwn(row)
					: [group.label, row.label, ...propertiesOf(row)].some((name) =>
							name.toLowerCase().includes(words),
						),
			);
			if (rows.length === 0) return [];
			const names = new Set(group.rows.flatMap(propertiesOf));
			return [
				{
					handle: group.handle,
					label: group.label,
					blocks: words ? rows.map((row): Block => ({ kind: 'row', row })) : blocksOf(rows),
					own: here.filter(({ property }) => names.has(property)),
					hidden: words ? 0 : useful.length - rows.length,
				},
			];
		}),
	);
	const isCentered = $derived(
		['margin-left', 'margin-right'].every((one) => design.cell('', [one]).css === 'auto'),
	);
	let choosing = $state(false);
	const imageTypes = (Object.keys(assetTypes) as (keyof typeof assetTypes)[]).filter(isImage);
</script>

{#snippet item(name: string, run: () => void, disabled = false)}
	<MenuItem {disabled} onSelect={run}>{name}</MenuItem>
{/snippet}

{#snippet line(row: StyleRow, isHalf = false)}
	<StyleRowLine
		{design}
		{shared}
		{row}
		{isHalf}
		onimage={seesLibrary && !edit ? () => (choosing = true) : undefined}
	/>
{/snippet}

{#if Object.keys(parts).length === 0}
	<p class="text-muted-foreground">{element.label} has no styles of its own.</p>
{:else}
	<div class="flex flex-col gap-3">
		{#if languages}
			<div class="flex flex-wrap gap-1">
				{#each [languages.own, width, ...(at === 'default' ? [] : [stateLabel]), edit ? scopeTitle : 'Instance'] as name (name)}
					<Badge class="bg-secondary!">{name}</Badge>
				{/each}
			</div>
			<p class="text-muted-foreground">
				{languages.own} uses the shared structure. {ownCount > 0
					? `Only ${count(ownCount, 'value')} of this element ${ownCount === 1 ? 'is' : 'are'} overridden.`
					: `A change here is seen only in ${languages.own}.`}
			</p>
			{#if ownCount > 0 && !isFixed && !edit}
				<Button
					variant="outline"
					class="self-start"
					onclick={() =>
						structure.style(
							element.path,
							Object.keys(styles).flatMap((part) =>
								design.withoutValues(entriesOf({ [part]: styles[part] })),
							),
						)}
				>
					Reset to {languages.origin}
				</Button>
			{/if}
		{/if}
		{#if isFixed && !element.isInherited}
			<p class="text-muted-foreground">The styles cannot be changed now.</p>
		{/if}
		{#if Object.keys(parts).length > 1}
			<Select
				aria-label="Part"
				value={part}
				options={Object.entries(parts).map(([value, label]) => ({ value, label }))}
				onchange={(next) => (design.wantedPart = next)}
			/>
		{/if}
		{#if shared.library}
			<StyleTargets
				{design}
				{shared}
				readonly={isFixed || languages !== undefined}
				onscope={(next) => {
					const [kind, handle] = next.split(':');
					if (kind === 'class') void shared.scope('classes', handle);
					else if (kind === 'base') void shared.scope('components', element.node.component);
					else shared.leaveScope();
				}}
				onchange={(classes) => structure.classes(element.path, part, classes)}
				oncreate={shared.library.mayManage && !edit ? (name) => (creating = name) : undefined}
			/>
			{#if edit}{#key edit}<StyleScope {shared} {edit} title={scopeTitle} />{/key}{/if}
		{/if}
		<div class="flex items-center gap-2">
			<Select
				aria-label="State"
				value={at}
				options={states.map(({ handle, label }) => ({ value: handle, label }))}
				class="min-w-0 flex-1"
				onchange={(next) => isState(next) && (design.at = next)}
			/>
			<StyleOverrides
				{design}
				mayClass={!edit && !languages && !!shared.library?.mayManage}
				onsaveasclass={() => (creating = '')}
			/>
			<Button
				variant="ghost"
				size="icon"
				class="aria-pressed:bg-accent"
				aria-label="Search properties"
				title="Search properties"
				aria-pressed={isSearching}
				onclick={() => {
					isSearching = !isSearching;
					search = '';
				}}
			>
				<Search aria-hidden="true" />
			</Button>
			<DropdownMenu class="w-56">
				{#snippet trigger(props)}
					<Button {...props} variant="ghost" size="icon" aria-label="Styles">
						<Ellipsis aria-hidden="true" />
					</Button>
				{/snippet}
				{@render item('Copy styles', design.copy, entries.length === 0)}
				{@render item('Paste styles', design.paste, readonly || !design.canPaste)}
				{@render item('Inspect CSS', () => (inspecting = true), entries.length === 0)}
				<MenuSeparator />
				{@render item(
					`Reset ${width}`,
					() => reset(entries.filter((entry) => entry.breakpoint === breakpoint)),
					readonly || !entries.some((entry) => entry.breakpoint === breakpoint),
				)}
				{@render item(
					`Reset ${stateLabel} state`,
					() => reset(entries.filter((entry) => entry.state === at)),
					readonly || !entries.some((entry) => entry.state === at),
				)}
			</DropdownMenu>
		</div>
		{#if isSearching}
			<!-- svelte-ignore a11y_autofocus -->
			<SearchInput
				aria-label="Find a property"
				placeholder="Find a property"
				autofocus
				bind:value={search}
			/>
		{/if}
		{#if breakpoint !== 'desktop'}
			<p class="text-xs text-muted-foreground">
				{breakpoint === 'tablet'
					? 'A change is seen on Tablet and Mobile.'
					: 'A change is seen only on Mobile.'}
			</p>
		{/if}
		{#if at === 'hover'}
			<Alert variant="warning">Touch devices may never show Hover.</Alert>
		{/if}
		{#if design.look === null}
			<Alert variant="warning">
				The page does not show this part, so its styles are kept but not seen. It can be empty, or
				its component does not use the class of the part.
			</Alert>
		{/if}
	</div>

	{#each groups as { handle, label, blocks, own: changed, hidden } (handle)}
		{const isOpen = $derived(words !== '' || !closed.has(handle))}
		<section class="-mx-4 mt-4 border-t px-4 pt-3" aria-labelledby="style-{handle}">
			<div class="flex items-center gap-1">
				<h3 id="style-{handle}" class="min-w-0 flex-1 font-semibold">
					<button
						type="button"
						aria-expanded={isOpen}
						class="flex h-8 w-full cursor-pointer items-center gap-1.5 text-left"
						onclick={() => {
							if (!closed.delete(handle)) closed.add(handle);
						}}
					>
						{#if isOpen}
							<ChevronDown class="size-4 text-muted-foreground" aria-hidden="true" />
						{:else}
							<ChevronRight class="size-4 text-muted-foreground" aria-hidden="true" />
						{/if}
						{label}
					</button>
				</h3>
				{#if handle === 'spacing' && !readonly}
					<Button
						variant="ghost"
						size="icon-sm"
						class="aria-pressed:border-border aria-pressed:bg-accent"
						aria-label="Center in the parent"
						title="Center in the parent"
						aria-pressed={isCentered}
						onclick={() =>
							design.put(
								['margin-left', 'margin-right'],
								!isCentered
									? 'auto'
									: changed.some(({ property }) => property === 'margin-left')
										? null
										: '0',
							)}
					>
						<AlignHorizontalJustifyCenter aria-hidden="true" />
					</Button>
				{/if}
				{#if changed.length > 0 && !readonly}
					<Button
						variant="ghost"
						size="sm"
						class="text-brand-secondary"
						aria-label="Reset {label}"
						onclick={() => reset(changed)}
					>
						Reset
					</Button>
				{/if}
			</div>
			{#if isOpen}
				<div class="mt-2 mb-1 flex flex-col gap-2">
					{#each blocks as block (block.kind === 'row' ? block.row.id : block.kind === 'half' ? block.rows[0]!.id : block.kind)}
						{#if block.kind === 'row'}
							{@render line(block.row)}
						{:else if block.kind === 'half'}
							<div class="grid grid-cols-2 gap-2">
								{#each block.rows as row (row.id)}{@render line(row, true)}{/each}
							</div>
						{:else if block.kind === 'grid'}
							<StyleGrid {design} />
						{:else if block.kind === 'align'}
							<StyleAlign
								{design}
								align={block.align}
								justify={block.justify}
								isGrid={block.justify.id === 'layout-justify-items'}
							/>
						{:else}
							<StyleSpacing {design} {shared} padding={block.padding} margin={block.margin} />
						{/if}
					{/each}
					{#if hidden > 0 || full.has(handle)}
						<Button
							variant="ghost"
							size="sm"
							class="self-start text-muted-foreground"
							aria-expanded={full.has(handle)}
							aria-label="{full.has(handle) ? 'Less' : 'More'} in {label}"
							onclick={() => {
								if (!full.delete(handle)) full.add(handle);
							}}
						>
							{full.has(handle) ? 'Less' : 'More'}
						</Button>
					{/if}
				</div>
			{/if}
		</section>
	{:else}
		<p class="mt-4 text-muted-foreground">No property is called “{search.trim()}”.</p>
	{/each}
{/if}

<CssDialog bind:open={inspecting} title="CSS of {element.label}" css={design.css} />
{#if creating !== undefined}
	<CreateClass
		{shared}
		label={element.label}
		name={creating}
		{entries}
		{show}
		onclose={() => (creating = undefined)}
		oncreate={(handle, moved) => {
			creating = undefined;
			if (moved) {
				structure.classes(element.path, part, [...applied, handle], design.withoutValues(moved));
			}
			toast.success('Class created', {
				id: 'styles',
				description: 'It is a draft. Press it above the styles to change and publish it.',
			});
		}}
	/>
{/if}
{#if choosing}
	{const now = $derived(here.find(({ property }) => property === 'background-image')?.value)}
	<ChooseAssets
		bind:open={() => true, (next) => !next && (choosing = false)}
		field={{
			handle: 'image',
			label: 'Background',
			type: 'assets',
			container: ANY_CONTAINER,
			folder: '',
			max: 1,
			types: imageTypes,
			required: false,
			localizable: true,
		}}
		title="Choose background"
		chosen={typeof now === 'object' ? [now[0]!.asset] : []}
		{files}
		onchoose={(rows, [id]) => {
			onfiles(rows);
			if (id) set({ 'background-image': [{ asset: id }] });
			choosing = false;
		}}
	/>
{/if}
