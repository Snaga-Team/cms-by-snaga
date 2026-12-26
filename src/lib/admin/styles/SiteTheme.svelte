<script lang="ts">
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import SunMoon from '@lucide/svelte/icons/sun-moon';
	import { Popover } from 'bits-ui';
	import { MediaQuery } from 'svelte/reactivity';
	import type { CanvasView } from '../visual/canvas-view.svelte.ts';
	import { chooseTheme, preferences } from '../utilities/preferences.svelte.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	/** The mode of the site on the canvas and the one of the CMS. Neither changes the other. */
	let { view, shared }: { view: CanvasView; shared: SharedStyles } = $props();

	const modes = [
		{ value: 'system', label: 'System', icon: SunMoon },
		{ value: 'light', label: 'Light', icon: Sun },
		{ value: 'dark', label: 'Dark', icon: Moon },
	] as const;
	let open = $state(false);
	const site = $derived(view.theme ?? 'system');
	const { label, icon: Icon } = $derived(modes.find(({ value }) => value === site)!);
	const prefersDark = new MediaQuery('prefers-color-scheme: dark');
	const isDark = $derived(site === 'system' ? prefersDark.current : site === 'dark');
	const colors = $derived(
		[...shared.variables.values()].filter(({ group }) => group === 'colors').slice(0, 8),
	);
	const options = modes.map(({ value, label }) => ({ value, label }));
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				size="icon"
				aria-label="Site theme: {label}"
				title="Site theme: {label}"
			>
				<Icon aria-hidden="true" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			align="end"
			sideOffset={8}
			aria-label="Site theme"
			class="z-50 flex w-72 flex-col gap-4 border bg-popover p-4 text-popover-foreground outline-none"
		>
			<h2 class="text-base font-semibold">Site theme</h2>
			<Field id="site-mode" label="Site mode" hint="Only on this canvas. Visitors have their own.">
				{#snippet children(control)}
					<Select
						{...control}
						value={site}
						{options}
						onchange={(next) =>
							(view.theme = next === 'light' || next === 'dark' ? next : undefined)}
					/>
				{/snippet}
			</Field>
			<Field id="editor-mode" label="Editor mode">
				{#snippet children(control)}
					<Select
						{...control}
						value={preferences().theme}
						{options}
						onchange={(next) => void chooseTheme(next)}
					/>
				{/snippet}
			</Field>
			{#if colors.length > 0}
				<ul class="flex gap-1" aria-label="Colors of the site in this mode">
					{#each colors as { handle, title, value, dark } (handle)}
						{const color = $derived(isDark ? (dark ?? value) : value)}
						<li class="h-8 flex-1 border" title="{title} · {color}" style:background-color={color}>
							<span class="sr-only">{title}: {color}</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if shared.library}
				<Button
					variant="outline"
					class="self-start"
					onclick={() => {
						open = false;
						shared.panel = true;
					}}
				>
					Manage modes
				</Button>
			{/if}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
