<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import type { LayoutArea } from './layout-kinds.ts';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import NewThingDialog from '../ui/NewThingDialog.svelte';
	import { initially } from '../initially.ts';

	/** A template or a shared section, another variant of one, or a copy of a section. The parent makes a new dialog for every opening. */
	interface Props {
		open: boolean;
		area: LayoutArea;
		/** The template that gets a layout. */
		of?: { handle: string; title: string } | undefined;
		/** Makes a section of its own from `of`. */
		isCopy?: boolean;
		/** Only for a new template. */
		collections?: { handle: string; title: string }[];
	}
	let { open = $bindable(), area, of, isCopy = false, collections = [] }: Props = $props();
	const thing = $derived(
		isCopy ? 'copy' : of ? 'variant' : area === 'sections' ? 'section' : 'template',
	);
	const isTemplate = $derived(area === 'templates' && !of);

	let collection = $state(initially(() => collections[0]?.handle ?? ''));

	const create = (values: { title: string; handle: string }) =>
		api('POST', of ? `${area}/${of.handle}/${isCopy ? 'copy' : 'variants'}` : area, {
			...values,
			...(isTemplate && { collection }),
		});

	async function oncreated(_: unknown, { title, handle }: { title: string; handle: string }) {
		toast.success(`${title.trim()} created`);
		changes[area]++;
		await goto(`/admin/${area}/${of && !isCopy ? `${of.handle}?variant=${handle}` : handle}`);
		open = false;
	}
</script>

<NewThingDialog
	bind:open
	title={isCopy ? 'Create independent copy' : of ? 'Add variant' : `New ${thing}`}
	description={isCopy
		? `A new shared section with the variants of ${of?.title}. No page is linked to it.`
		: !of
			? undefined
			: area === 'sections'
				? `Starts as a copy of the first variant of ${of.title}. Pages keep the variant they have.`
				: `Starts as a copy of the Default layout of ${of.title}. Entries keep the layout they have.`}
	id="template"
	submit="Create {thing}"
	{create}
	{oncreated}
>
	{#snippet children({ errorOf })}
		{#if isTemplate}
			<Field
				id="template-collection"
				label="Collection"
				error={errorOf('collection')}
				hint="Its fields can fill the elements. The first template of a collection becomes its own at once, but the site stays as it is until you publish the template."
			>
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={collection}
						options={collections.map(({ handle, title }) => ({ value: handle, label: title }))}
					/>
				{/snippet}
			</Field>
		{/if}
	{/snippet}
</NewThingDialog>
