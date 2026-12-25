<script lang="ts">
	import type { CollectionList, CreatedCollection } from '../../server/content/content-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Field from '../ui/Field.svelte';
	import PrefixedInput from '../ui/PrefixedInput.svelte';
	import Select from '../ui/Select.svelte';
	import NewThingDialog from '../ui/NewThingDialog.svelte';

	/** The parent makes a new dialog for every opening. */
	interface Props {
		open: boolean;
		sources: CollectionList['sources'];
	}
	let { open = $bindable(), sources }: Props = $props();

	let route = $state('');
	let blueprint = $state('new');
	let source = $state('');
	let created = $state.raw<CreatedCollection>();
	/** Of what was created. */
	let createdTitle = $state('');

	async function create(values: {
		title: string;
		handle: string;
	}): Promise<ApiResult<CreatedCollection>> {
		if (blueprint === 'copy' && !source) {
			const errors = [{ handle: 'source', message: 'Choose a blueprint' }];
			return { ok: false, status: 0, message: '', errors, details: undefined };
		}
		const path = route.trim().replace(/^\/+/, '');
		return api('POST', 'collections', {
			...values,
			route: path && `/${path}`,
			...(blueprint === 'copy' && { source }),
		});
	}

	function oncreated(data: CreatedCollection, { title }: { title: string }) {
		created = data;
		createdTitle = title;
		changes.collections++;
	}
	const focus = (node: HTMLElement) => node.focus();
</script>

{#snippet done()}
	<div tabindex="-1" class="outline-none" {@attach focus}>
		<p>{createdTitle.trim()} and its blueprint are ready.</p>
		{#if !created?.mayOpen}
			<p class="mt-2 text-muted-foreground">
				Your role does not include this collection yet. An administrator can add it to the role.
			</p>
		{/if}
	</div>
{/snippet}

<NewThingDialog
	bind:open
	title={created ? 'Collection created' : 'New collection'}
	class="max-w-100"
	id="collection"
	submit="Create collection"
	tight
	{create}
	{oncreated}
	done={created && done}
>
	{#snippet children({ handle, errorOf })}
		<Field
			id="collection-route"
			label="Route"
			error={errorOf('route')}
			hint="Empty: entries have no pages of their own."
		>
			{#snippet children(control)}
				<PrefixedInput
					{...control}
					prefix="/"
					bind:value={route}
					placeholder="{handle || 'recipes'}/{'{slug}'}"
				/>
			{/snippet}
		</Field>
		<Field id="collection-blueprint" label="Blueprint">
			{#snippet children(control)}
				<Select
					{...control}
					bind:value={blueprint}
					options={[
						{ value: 'new', label: 'Create new' },
						...(sources.length > 0 ? [{ value: 'copy', label: 'Copy existing' }] : []),
					]}
				/>
			{/snippet}
		</Field>
		{#if blueprint === 'copy'}
			<Field id="collection-source" label="Source" error={errorOf('source')}>
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={source}
						placeholder="Choose…"
						options={sources.map((one) => ({ value: one.handle, label: one.title }))}
					/>
				{/snippet}
			</Field>
		{/if}
	{/snippet}
	{#snippet doneFooter()}
		{#if created}
			{#if !created.mayOpen && !created.mayEditBlueprint}
				<Button onclick={() => (open = false)}>Close</Button>
			{/if}
			{#if created.mayOpen}
				<Button variant="outline" href="/admin/collections/{created.handle}">
					Open collection
				</Button>
			{/if}
			{#if created.mayEditBlueprint}
				<Button href="/admin/blueprints/collections/{created.handle}">Edit blueprint</Button>
			{/if}
		{/if}
	{/snippet}
</NewThingDialog>
