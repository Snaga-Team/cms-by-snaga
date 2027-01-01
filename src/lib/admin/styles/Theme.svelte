<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import Plus from '@lucide/svelte/icons/plus';
	import { onDestroy, onMount, tick } from 'svelte';
	import type { StyleLibrary } from '../../server/styles/styles-types.ts';
	import { breakpoints } from '../../styles.ts';
	import { policies, variableGroups, type VariableGroup } from '../../theme.ts';
	import { api } from '../api.ts';
	import { initially } from '../initially.ts';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import SearchInput from '../ui/SearchInput.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import { getThemePreview, setThemePreview } from '../utilities/preferences.ts';
	import { describeFontValue } from './font-value.ts';
	import EditVariable from './EditVariable.svelte';
	import PublishVariables from './PublishVariables.svelte';
	import { SharedStyles } from './shared-styles.svelte.ts';
	import ThemePreview from './ThemePreview.svelte';
	import VariableSample from './VariableSample.svelte';

	/** Variables of the site without the visual editor. The CMS has a look of its own. */
	let { me }: { me: string } = $props();

	let preview = $state<ThemePreview>();
	const shared = new SharedStyles(
		initially(() => me),
		() => void preview?.refresh(),
	);
	onDestroy(shared.close);

	let failure = $state<string>();
	async function load() {
		failure = undefined;
		const result = await api('GET', 'styles');
		if (result.ok) shared.library = result.data;
		else failure = result.message;
	}
	/** The browser remembers it. */
	let hasPreview = $state(true);
	onMount(() => {
		hasPreview = getThemePreview();
		void load();
	});
	function togglePreview() {
		hasPreview = !hasPreview;
		setThemePreview(hasPreview);
	}

	let search = $state('');
	const words = $derived(search.trim().toLowerCase());
	const all = $derived([...shared.variables.values()]);
	const drafts = $derived(all.filter(({ seen }) => seen.draft).length);
	const groups = $derived(
		variableGroups.flatMap((group) => {
			const variables = all.filter(
				(one) => one.group === group.handle && one.title.toLowerCase().includes(words),
			);
			return words && variables.length === 0 ? [] : [{ ...group, variables }];
		}),
	);
	const policyOf = ({ policies: chosen }: StyleLibrary, group: VariableGroup) =>
		policies.find(({ handle }) => handle === chosen[group])!;

	let publishing = $state(false);
	/** Dialogs stand here, over the list and not over the page of the site. */
	let place = $state<HTMLElement>();
	const isBusy = $derived(publishing || shared.asked !== undefined);
	let list = $state<HTMLElement>();
	/** The list cannot take the focus while a dialog closes, so it gets it back here. */
	$effect(() => {
		if (!isBusy) return;
		const opener = document.activeElement;
		return () =>
			void tick().then(() => {
				const isThere = opener instanceof HTMLElement && opener.isConnected;
				(isThere ? opener : list?.querySelector('input'))?.focus();
			});
	});
</script>

<PageHeader title="Theme" context="Structure">
	{#if shared.library}
		<Button variant="outline" onclick={togglePreview}>
			{#if hasPreview}
				<PanelRightClose aria-hidden="true" />
				Hide preview
			{:else}
				<PanelRightOpen aria-hidden="true" />
				Show preview
			{/if}
		</Button>
	{/if}
	{#if shared.library?.mayManage}
		{#if drafts > 0}
			<Button variant="outline" disabled={isBusy} onclick={() => (publishing = true)}>
				Publish all ({drafts})
			</Button>
		{/if}
		<Button disabled={isBusy} onclick={() => (shared.asked = {})}>
			<Plus aria-hidden="true" />
			New variable
		</Button>
	{/if}
</PageHeader>

<div
	class={['grid grid-cols-1 gap-6', hasPreview && 'lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]']}
>
	<div class="relative">
		<div bind:this={list} inert={isBusy}>
			{#if failure !== undefined}
				<Card padding={0}>
					<TableState title="Unable to load the variables" message={failure} onretry={load} />
				</Card>
			{:else if !shared.library}
				<div class="flex flex-col gap-3" role="status" aria-label="Loading the variables">
					{#each { length: 6 }, index (index)}<Skeleton class="h-12" />{/each}
				</div>
			{:else}
				{const library = $derived(shared.library)}
				<SearchInput
					class="mb-4"
					aria-label="Search variables"
					placeholder="Search variables"
					bind:value={search}
				/>
				<div class={['mb-4 grid grid-cols-1 items-start gap-3', !hasPreview && 'xl:grid-cols-2']}>
					{#each groups as { handle, label, variables } (handle)}
						{const policy = $derived(policyOf(library, handle))}
						<Card as="section" padding={0} aria-labelledby="theme-{handle}">
							<div class="flex items-baseline justify-between gap-2 border-b px-3 py-2">
								<h2 id="theme-{handle}" class="font-semibold">{label}</h2>
								<span class="flex items-center gap-1.5 text-xs text-muted-foreground">
									<Lock class="size-3" aria-hidden="true" />
									{policy.label} · {policy.hint}
								</span>
							</div>
							<ul>
								{#each variables as one (one.handle)}
									<li class="border-b last:border-b-0">
										<button
											type="button"
											class="flex h-9 w-full cursor-pointer items-center gap-3 px-3 text-left hover:bg-accent"
											onclick={() => (shared.asked = { handle: one.handle })}
										>
											<VariableSample variable={one} files={shared.files} />
											<span class="min-w-0 flex-1 truncate font-medium" title={one.title}>
												{one.title}
											</span>
											{#if one.seen.draft}<Badge>Draft</Badge>{/if}
											{#if one.isChanged}<Badge>Changed</Badge>{/if}
											{const light = $derived(one.font ? describeFontValue(one.font) : one.value)}
											{const dark = $derived(one.dark === one.value ? undefined : one.dark)}
											<Caption
												verbatim
												as="span"
												class="max-w-1/2 truncate"
												title={dark === undefined ? light : `${one.value} / ${dark}`}
											>
												{light}{#if dark !== undefined}<span class="sr-only">, dark </span>
													<span aria-hidden="true">/</span>
													{dark}{/if}
											</Caption>
										</button>
									</li>
								{:else}
									<li class="px-3 py-2 text-muted-foreground">None yet</li>
								{/each}
							</ul>
						</Card>
					{:else}
						<p class="text-muted-foreground" role="status">
							No variable is called “{search.trim()}”.
						</p>
					{/each}
				</div>
				<div class="text-muted-foreground">
					<p class="flex items-center gap-1.5">
						<Lock class="size-3.5 shrink-0" aria-hidden="true" />
						Breakpoints
					</p>
					<p class="mt-1 text-xs">
						{breakpoints
							.filter(({ from }) => from > 0)
							.map(({ label, from }) => `${label} from ${from} px`)
							.join(', ')}. The code of the site sets these and what each group allows.
					</p>
				</div>
			{/if}
		</div>
		<div class="pointer-events-none absolute inset-0 z-10">
			<div bind:this={place} class={['sticky top-0', !hasPreview && 'ml-auto max-w-104']}></div>
		</div>
	</div>
	{#if shared.library}
		<!-- Only hidden, so the chosen page, mode and width are there when it is shown again. -->
		<div
			class={['h-[calc(var(--screen)-8rem)] min-h-100 lg:sticky lg:top-0', !hasPreview && 'hidden']}
		>
			<ThemePreview bind:this={preview} />
		</div>
	{/if}
</div>

{#if place && shared.asked && shared.library}
	{#key shared.asked}<EditVariable {shared} asked={shared.asked} inside={place} />{/key}
{/if}
{#if place && publishing}
	<PublishVariables
		inside={place}
		onclose={(library) => {
			publishing = false;
			if (!library) return;
			shared.library = library;
			void preview?.refresh();
		}}
	/>
{/if}
