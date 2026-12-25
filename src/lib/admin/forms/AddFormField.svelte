<script lang="ts">
	import { formTypeNames, formTypes, type FormFieldType } from '../../form-fields.ts';
	import { formIconOf } from './form-icons.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Input from '../ui/Input.svelte';

	/** The types that a visitor can fill in. */
	let { open = $bindable(), onpick }: { open: boolean; onpick: (type: FormFieldType) => void } =
		$props();
	let search = $state('');
	let picked = false;
	const types = $derived(
		formTypeNames.filter((type) =>
			formTypes[type].label.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	function pick(type: FormFieldType) {
		picked = true;
		onpick(type);
		open = false;
	}
</script>

<Dialog
	bind:open
	title="Add field"
	class="max-w-190"
	onCloseAutoFocus={(event) => {
		// The label of the new field takes the focus.
		if (!picked) return;
		event.preventDefault();
		document.getElementById('setting-label')?.focus();
	}}
>
	<Input
		type="search"
		aria-label="Search field types"
		placeholder="Search field types…"
		bind:value={search}
		data-autofocus
		autocomplete="off"
	/>
	{#if types.length > 0}
		<Caption as="h3" tracked class="mt-4 mb-2">Basic</Caption>
		<ul class="grid grid-cols-3 gap-2 max-sm:grid-cols-1" aria-label="Basic">
			{#each types as type (type)}
				{const Icon = $derived(formIconOf(type))}
				<li>
					<button
						type="button"
						class="flex min-h-9 w-full cursor-pointer items-center gap-2 border bg-background px-3 text-left hover:bg-muted"
						onclick={() => pick(type)}
					>
						<Icon class="size-4 shrink-0" aria-hidden="true" />
						{formTypes[type].label}
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="my-4 text-muted-foreground" role="status">No matching field types.</p>
		<Button variant="outline" onclick={() => (search = '')}>Clear search</Button>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
	{/snippet}
</Dialog>
