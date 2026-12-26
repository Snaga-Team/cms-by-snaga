<script lang="ts">
	import Lock from '@lucide/svelte/icons/lock';
	import { fieldTypes, offeredTypes, type FieldType } from '../../field-types.ts';
	import type { Builder } from './builder.svelte.ts';
	import { iconOf } from './field-icons.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Input from '../ui/Input.svelte';

	/** The catalog of types. */
	interface Props {
		open: boolean;
		builder: Builder;
		onpick: (type: FieldType) => void;
	}
	let { open = $bindable(), builder, onpick }: Props = $props();
	let search = $state('');

	const all = $derived([
		...offeredTypes.map((type) => ({
			type,
			label: fieldTypes[type].label as string,
			group: fieldTypes[type].group as string,
			icon: iconOf(type),
			reason: builder.typeProblem(type),
		})),
	]);
	const order = [
		'Basic',
		'Date & Time',
		'Media',
		'Relationships',
		'Structure',
		'Advanced',
		'Interface',
	];
	const groups = $derived(
		order
			.map((group) => ({
				group,
				types: all.filter(
					(one) =>
						one.group === group &&
						`${one.label} ${group}`.toLowerCase().includes(search.trim().toLowerCase()),
				),
			}))
			.filter(({ types }) => types.length > 0),
	);
	const pick = (type: FieldType) => {
		// Closing takes the section away from the parent.
		onpick(type);
		open = false;
	};
</script>

<Dialog
	bind:open
	title="Add field"
	class="max-w-190"
	onCloseAutoFocus={(event) => event.preventDefault()}
>
	<Input
		type="search"
		aria-label="Search field types"
		placeholder="Search field types…"
		bind:value={search}
		data-autofocus
		autocomplete="off"
	/>
	{#each groups as { group, types } (group)}
		<section aria-label={group} class="mt-4">
			<Caption as="h3" tracked class="mb-2">{group}</Caption>
			<ul class="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
				{#each types as { type, label, icon: Icon, reason } (label)}
					<li>
						<button
							type="button"
							disabled={reason !== undefined}
							class="flex min-h-9 w-full cursor-pointer items-center gap-2 border bg-background px-3 text-left hover:bg-muted disabled:cursor-default disabled:text-muted-foreground disabled:hover:bg-background"
							onclick={() => pick(type)}
						>
							<Icon class="size-4 shrink-0" aria-hidden="true" />
							<span class="min-w-0 flex-1 py-1.5">
								{label}
								{#if reason}<span class="block text-xs">{reason}</span>{/if}
							</span>
							{#if reason}<Lock class="size-4 shrink-0" aria-hidden="true" />{/if}
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		<p class="my-4 text-muted-foreground" role="status">No matching field types.</p>
		<Button variant="outline" onclick={() => (search = '')}>Clear search</Button>
	{/each}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
	{/snippet}
</Dialog>
