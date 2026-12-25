<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { setKinds, type SetArea } from './set-kinds.ts';
	import Field from '../ui/Field.svelte';
	import PrefixedInput from '../ui/PrefixedInput.svelte';
	import Select from '../ui/Select.svelte';
	import NewThingDialog from '../ui/NewThingDialog.svelte';

	/** The parent makes a new dialog for every opening. */
	let { area, open = $bindable() }: { area: SetArea; open: boolean } = $props();
	const kind = $derived(setKinds[area]);
	/** Only of a menu. */
	let depth = $state('2');

	const create = (values: { title: string; handle: string }) =>
		api('POST', area, {
			...values,
			...(area === 'navigation' && { maxDepth: Number(depth) }),
		});

	async function oncreated(_: unknown, { title, handle }: { title: string; handle: string }) {
		toast.success(`${title.trim()} created`);
		changes[area]++;
		await goto(`/admin/${area}/${handle}`);
		open = false;
	}
</script>

<NewThingDialog
	bind:open
	title="New {kind.thing}"
	id="set"
	submit="Create {kind.short}"
	{create}
	{oncreated}
>
	{#snippet children({ handle })}
		{#if area === 'navigation'}
			<Field id="set-maxDepth" label="Max depth">
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={depth}
						options={['1', '2', '3', '4', '5'].map((value) => ({ value, label: value }))}
					/>
				{/snippet}
			</Field>
		{/if}
		<Field id="set-blueprint" label="Blueprint" hint="Created with the {kind.short}.">
			{#snippet children(control)}
				<PrefixedInput {...control} prefix="blueprints/{area}/" value="{handle}.yaml" readonly />
			{/snippet}
		</Field>
	{/snippet}
</NewThingDialog>
