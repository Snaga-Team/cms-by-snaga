<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Lock from '@lucide/svelte/icons/lock';
	import Variable from '@lucide/svelte/icons/variable';
	import { Popover } from 'bits-ui';
	import type { StyleProperty } from '../../style-properties.ts';
	import { policies, useOfVariable, variableGroups, type VariableGroup } from '../../theme.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import VariableValue from './VariableValue.svelte';

	/** Links a property to a variable of the theme. */
	interface Props {
		shared: SharedStyles;
		group: VariableGroup;
		properties: readonly StyleProperty[];
		label: string;
		/** What is seen now, as CSS. */
		value: string;
		/** The value is of this very place. */
		isOwn: boolean;
		/** Stands in place of the input, because the value is a variable or has to be one. */
		isWhole: boolean;
		readonly: boolean;
		onset: (value: string) => void;
	}
	let { shared, group, properties, label, value, isOwn, isWhole, readonly, onset }: Props =
		$props();

	let open = $state(false);
	const { label: groupLabel, noun } = $derived(
		variableGroups.find(({ handle }) => handle === group)!,
	);
	const policy = $derived(
		policies.find(({ handle }) => handle === (shared.library?.policies[group] ?? 'preferred'))!,
	);
	const current = $derived(shared.variableOf(value));
	const fitting = $derived(
		[...shared.variables.values()].filter(
			(one) =>
				one.group === group &&
				properties.every((property) => CSS.supports(property, one.value)) &&
				// Of a new class a variable needs to be live too, so it is only marked below.
				one.value !== '',
		),
	);
</script>

<Popover.Root bind:open>
	<Popover.Trigger disabled={readonly}>
		{#snippet child({ props })}
			{#if isWhole}
				<button
					{...props}
					type="button"
					aria-label="{label}: {current?.title ?? 'choose a variable'}"
					class={[
						'control flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 text-left disabled:cursor-default',
						isOwn && 'border-brand-secondary!',
					]}
				>
					<Variable class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class={['min-w-0 flex-1 truncate', !(current && isOwn) && 'text-muted-foreground']}>
						{current?.title ?? (value || 'Choose')}
					</span>
				</button>
			{:else if !readonly}
				<Button
					{...props}
					variant="ghost"
					size="icon-sm"
					aria-label="{label}, variables"
					title="Choose a variable"
				>
					<Variable aria-hidden="true" />
				</Button>
			{/if}
		{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			align="end"
			sideOffset={4}
			aria-label="Variables for {label}"
			class="z-50 flex max-h-(--bits-popover-content-available-height) w-72 flex-col gap-3 overflow-y-auto border bg-popover p-4 text-popover-foreground outline-none"
		>
			<div>
				<h4 class="font-semibold">{groupLabel}</h4>
				<p class="flex items-center gap-1.5 text-muted-foreground">
					{#if policy.handle === 'strict'}<Lock class="size-3.5" aria-hidden="true" />{/if}
					{policy.label} · {policy.hint}
				</p>
			</div>
			<ul>
				{#each fitting as one (one.handle)}
					<li>
						<button
							type="button"
							aria-pressed={current?.handle === one.handle}
							class="flex min-h-9 w-full cursor-pointer items-center gap-2 px-2 text-left hover:bg-accent aria-pressed:bg-muted"
							onclick={() => {
								onset(useOfVariable(one.handle));
								open = false;
							}}
						>
							<span class="min-w-0 flex-1">
								<span class="block truncate">{one.title}</span>
								{#if !one.live}
									<span class="block text-xs text-muted-foreground">Not published</span>
								{/if}
							</span>
							<VariableValue variable={one} />
							{#if current?.handle === one.handle}
								<Check class="size-4 shrink-0" aria-hidden="true" />
							{/if}
						</button>
					</li>
				{:else}
					<li class="text-muted-foreground">There is no {noun} variable for it yet.</li>
				{/each}
			</ul>
			{#if isOwn && !current && policy.handle !== 'free'}
				<p class="text-muted-foreground">
					This value is local. Choose a variable to keep it linked to the theme.
				</p>
			{/if}
			<!-- A font has no value to copy: its files come with the variable. -->
			{#if isOwn && current && !current.font && policy.handle !== 'strict'}
				<Button
					variant="outline"
					class="self-start"
					title="The value stays, and no longer follows the variable"
					onclick={() => {
						onset(current.value);
						open = false;
					}}
				>
					Use a custom value
				</Button>
			{/if}
			{#if shared.library?.mayManage}
				<Button
					variant="outline"
					class="self-start"
					onclick={() => {
						open = false;
						shared.asked = {
							group,
							value: current ? '' : value,
							onmade: (handle) => onset(useOfVariable(handle)),
						};
					}}
				>
					Create {noun} variable
				</Button>
			{/if}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
