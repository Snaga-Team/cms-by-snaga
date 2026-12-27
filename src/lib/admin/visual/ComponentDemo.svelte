<script lang="ts">
	import { page } from '$app/state';
	import Link from '@lucide/svelte/icons/link';
	import { toast } from 'svelte-sonner';
	import { labelOfComponent } from '../../composition.ts';
	import {
		emptyDemo,
		exampleDemo,
		fillSlot,
		longDemo,
		packDemo,
		startDemo,
		unpackDemo,
		type Demo,
	} from '../../demo.ts';
	import type { ComponentView } from '../../server/visual/demo-types.ts';
	import type { StyleUsage } from '../../server/styles/style-impact.ts';
	import type { DemoState } from '../../preview/messages.ts';
	import { breakpoints, type Breakpoint } from '../../styles.ts';
	import { api, type ApiResult } from '../api.ts';
	import DraftInputs from '../content/DraftInputs.svelte';
	import { count } from '../format.ts';
	import { initially } from '../initially.ts';
	import StyleUses from '../styles/StyleUses.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import ViewTabs from '../ui/ViewTabs.svelte';
	import { fitOf } from './canvas.ts';
	import ComponentFacts from './ComponentFacts.svelte';
	import { DemoForm } from './demo-form.svelte.ts';
	import SitePreview from './SitePreview.svelte';

	/** A component in the look of the site, beside its values. Nothing here is saved. */
	let { view }: { view: ComponentView } = $props();
	const { handle, components, locale, seesLibrary } = initially(() => view);
	const info = components[handle]!;
	const slots = Object.entries(info.slots);

	const asked = page.url.searchParams;
	const given = asked.get('values');
	const linked = given === null ? undefined : unpackDemo(given);
	const isDamaged = given !== null && !linked;
	const form = new DemoForm(
		initially(() => view),
		linked ?? startDemo(components, handle),
	);

	let isFirst = true;
	$effect(() => {
		// Reads all of it, so any edit starts this again.
		const { demo } = form;
		if (isFirst) {
			isFirst = false;
			void form.preview(demo);
			return;
		}
		const timer = setTimeout(() => void form.preview(demo), 250);
		return () => clearTimeout(timer);
	});

	const cases: { label: string; make: () => Demo }[] = [
		{ label: 'Start values', make: () => startDemo(components, handle) },
		{ label: 'Empty fields', make: () => emptyDemo(form.demo) },
		{ label: 'Long text', make: () => longDemo(info, form.demo) },
	];
	const examples = (info.examples ?? []).map((one) => ({
		label: one.label,
		make: () => exampleDemo(components, handle, one),
	}));
	/** Found once: whether there is something to put in the slot. */
	const fillings = new Map(slots.map(([slot]) => [slot, fillSlot(components, handle, slot)]));
	function setSlot(slot: string, isFilled: boolean) {
		const { [slot]: _, ...others } = form.slots;
		form.slots = isFilled ? { ...others, [slot]: fillSlot(components, handle, slot) } : others;
	}

	const deviceNames = breakpoints.map((one) => one.handle);
	let mode = $state<'light' | 'dark'>(asked.get('theme') === 'dark' ? 'dark' : 'light');
	let device = $state<Breakpoint>(
		deviceNames.find((name) => name === asked.get('width')) ?? 'desktop',
	);
	const stateNames = { hover: 'Hover', focus: 'Focus' } as const;
	const allStates = Object.keys(stateNames) as DemoState[];
	const askedStates = asked.get('states')?.split(',') ?? [];
	let states = $state.raw(allStates.filter((state) => askedStates.includes(state)));
	const toggle = (state: DemoState) =>
		(states = allStates.filter((one) => states.includes(one) !== (one === state)));

	const size = $derived(breakpoints.find((one) => one.handle === device)!);
	let width = $state(0);
	let height = $state(0);
	const scale = $derived(fitOf(size.width, width));
	let preview = $state<SitePreview>();
	const showStates = () => preview?.tell({ type: 'states', states: [...states] });
	$effect(showStates);

	/** Servers and mail programs cut longer ones. */
	const LONGEST_LINK = 6000;
	async function copyLink() {
		const { origin, pathname } = page.url;
		const link = `${origin}${pathname}?${new URLSearchParams({
			values: packDemo(form.demo),
			...(mode === 'dark' && { theme: mode }),
			...(device !== 'desktop' && { width: device }),
			...(states.length > 0 && { states: states.join() }),
		})}`;
		if (link.length > LONGEST_LINK) {
			toast.error('The values are too long for a link', {
				description: 'Shorten the texts and try again.',
			});
			return;
		}
		try {
			await navigator.clipboard.writeText(link);
			toast('Link copied', { description: 'It opens the component with these values.' });
		} catch {
			// The clipboard needs HTTPS and a permission.
			toast.error('The browser did not allow copying');
		}
	}

	let usage = $state.raw<ApiResult<StyleUsage>>();
	async function loadUsage() {
		usage = undefined;
		usage = await api('GET', `components/${handle}/usage`);
	}
	$effect(() => void loadUsage());
</script>

<PageHeader title={info.label} context="Components" back="/admin/components">
	<Button variant="outline" onclick={copyLink}>
		<Link aria-hidden="true" />
		Copy link
	</Button>
</PageHeader>
{#if info.description}
	<p class="-mt-4 mb-6 max-w-160 whitespace-pre-line text-muted-foreground">{info.description}</p>
{/if}
{#if isDamaged}
	<div class="mb-6">
		<Alert variant="warning" title="The link is damaged">
			The component is shown with its start values.
		</Alert>
	</div>
{/if}

<div class="mb-6 grid gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
	<Card
		as="section"
		padding={4}
		aria-labelledby="demo-values"
		class="flex min-w-0 flex-col gap-5 self-start"
	>
		<div>
			<h2 id="demo-values" class="text-lg font-semibold">Values</h2>
			<p class="text-muted-foreground">Only for trying. Nothing is saved.</p>
		</div>
		{#each [{ title: 'Cases', items: cases }, { title: 'Examples', items: examples }] as { title, items } (title)}
			{#if items.length > 0}
				<div role="group" aria-label={title}>
					<Caption as="h3" class="mb-2">{title}</Caption>
					<div class="flex flex-wrap gap-2">
						{#each items as { label, make } (label)}
							<Button variant="outline" size="sm" onclick={() => form.use(make())}>{label}</Button>
						{/each}
					</div>
				</div>
			{/if}
		{/each}
		{#if slots.length > 0}
			<div>
				<Caption as="h3" class="mb-2">Slots</Caption>
				{#each slots as [slot, { label }] (slot)}
					<div class="flex min-h-8 items-center justify-between gap-3">
						<span class="min-w-0 wrap-anywhere">{label}</span>
						{#if fillings.get(slot)!.length > 0}
							<ViewTabs
								{label}
								options={[
									{ value: 'empty', label: 'Empty' },
									{ value: 'filled', label: 'Filled' },
								]}
								bind:value={
									() => (form.slots[slot] ? 'filled' : 'empty'),
									(next) => setSlot(slot, next === 'filled')
								}
							/>
						{:else}
							<span class="text-muted-foreground">Empty</span>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
		{#if form.problem}<Alert>{form.problem}</Alert>{/if}
		{#key form.version}
			<DraftInputs
				{form}
				fields={form.fields.filter((field) => !form.states.get(field.handle)?.hidden)}
				originLocale={locale}
				{seesLibrary}
				mayCreateTerms={false}
			/>
		{/key}
		{#if form.fields.length === 0}
			<p class="text-muted-foreground">It has no fields.</p>
		{/if}
	</Card>

	<Card
		as="section"
		padding={4}
		aria-labelledby="demo-preview"
		class="flex h-[calc(var(--screen)-8rem)] min-h-100 min-w-0 flex-col gap-3 lg:sticky lg:top-4"
	>
		<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
			<h2 id="demo-preview" class="text-lg font-semibold">Preview</h2>
			<div class="flex flex-wrap gap-x-4 gap-y-2">
				<div role="group" aria-label="States" class="flex gap-1">
					{#each allStates as state (state)}
						<Button
							variant="outline"
							size="sm"
							aria-pressed={states.includes(state)}
							class="aria-pressed:border-primary aria-pressed:bg-accent"
							onclick={() => toggle(state)}
						>
							{stateNames[state]}
						</Button>
					{/each}
				</div>
				<ViewTabs
					label="Mode of the site"
					options={[
						{ value: 'light', label: 'Light' },
						{ value: 'dark', label: 'Dark' },
					]}
					bind:value={mode}
				/>
				<ViewTabs
					label="Width of the site"
					options={breakpoints.toReversed().map(({ handle, label }) => ({ value: handle, label }))}
					bind:value={device}
				/>
			</div>
		</div>
		<div
			class="relative min-h-0 flex-1 overflow-hidden border bg-page"
			bind:clientWidth={width}
			bind:clientHeight={height}
		>
			{#if width > 0}
				<div
					class="absolute inset-y-0 left-1/2 -translate-x-1/2"
					style:width="{size.width * scale}px"
				>
					<SitePreview
						bind:this={preview}
						class="absolute inset-0"
						target={form.target}
						thing="component"
						interactive
						selected={undefined}
						label={undefined}
						theme={mode}
						size={{ width: size.width, height: height / scale, scale }}
						fallback="The description of the component is below."
						onselect={() => {}}
						onkey={() => {}}
						onshow={showStates}
						onretry={() => {
							form.target = undefined;
							void form.preview();
						}}
					/>
				</div>
			{/if}
		</div>
	</Card>
</div>

<div class="grid items-start gap-6 lg:grid-cols-2">
	<ComponentFacts {info} nameOf={(name) => labelOfComponent(components, name)} />
	<Card as="section" padding={4} aria-labelledby="demo-usage" class="flex flex-col gap-3">
		<h2 id="demo-usage" class="text-lg font-semibold">
			Where it is used
			{#if usage?.ok && usage.data.elements > 0}
				<span class="text-sm font-normal text-muted-foreground">
					{count(usage.data.elements, 'element')}
				</span>
			{/if}
		</h2>
		{#if usage?.ok}<StyleUses usage={usage.data} />
		{:else if usage}
			<Alert>{usage.message}</Alert>
			<Button variant="outline" class="self-start" onclick={loadUsage}>Retry</Button>
		{:else}
			<div role="status" aria-label="Loading where it is used"><Skeleton class="h-16" /></div>
		{/if}
	</Card>
</div>
