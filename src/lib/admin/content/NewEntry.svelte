<script lang="ts">
	import { goto } from '$app/navigation';
	import { adminPath, PAGES, thingOf } from '../../admin-path.ts';
	import type { PageTree } from '../../server/content/content-types.ts';
	import type { LayoutChoices } from '../../server/templates/templates-types.ts';
	import { slugify } from '../../slug.ts';
	import { api, type FieldError } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import PrefixedInput from '../ui/PrefixedInput.svelte';
	import Select from '../ui/Select.svelte';

	interface Props {
		open: boolean;
		collection: string;
		locale: string;
		/** Such as `/journal/{slug}`. Without a route there is no slug to ask for. */
		route: string | undefined;
		/** Key of the page above, for a page. Empty at the top level. */
		parent?: string;
	}
	let { open = $bindable(), parent = $bindable(''), collection, locale, route }: Props = $props();

	const DEFAULT = 'default';
	let title = $state('');
	let ownSlug = $state<string>();
	let busy = $state(false);
	let message = $state('');
	let errors = $state<FieldError[]>([]);

	const slug = $derived(ownSlug ?? slugify(title));
	/** Undefined: a page in this locale does not choose them. */
	let layouts = $state.raw<LayoutChoices>();
	let template = $state('');
	let layout = $state(DEFAULT);
	const variants = $derived(
		layouts?.templates.find(({ handle }) => handle === (template || layouts?.own))?.variants ?? [],
	);
	const ownTitle = $derived(
		layouts?.templates.find(({ handle }) => handle === layouts?.own)?.title,
	);
	let pages = $state.raw<PageTree['rows']>([]);
	$effect(() => {
		if (!open || collection !== PAGES) return;
		void api('GET', 'collections/pages/tree').then((result) => {
			if (result.ok) pages = result.data.rows;
			else message = 'The list of pages did not load. Close this and try again.';
		});
		const query = new URLSearchParams({ locale });
		void api('GET', `collections/pages/layouts?${query}`).then((result) => {
			if (result.ok) layouts = result.data;
		});
	});
	/** The part of the address before the slug. */
	const prefix = $derived.by(() => {
		if (!parent) return route?.replace('{slug}', '');
		const above = pages.find(({ key }) => key === parent);
		// The address of another locale would mislead.
		if (!above?.address || above.locale !== locale) return '…/';
		return `${decodeURI(above.address).replace(/\/$/, '')}/`;
	});

	const errorOf = (handle: string) => errors.find((error) => error.handle === handle)?.message;

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		message = '';
		errors = title.trim() ? [] : [{ handle: 'title', message: 'Title is required' }];
		if (errors.length > 0) {
			document.getElementById('new-title')?.focus();
			return;
		}
		busy = true;
		const result = await api('POST', `collections/${collection}/entries`, {
			locale,
			...(parent && { parent }),
			fields: {
				title: title.trim(),
				...(route && slug && { slug: slug.trim() }),
				...(template && { template }),
				...(layout !== DEFAULT && { layout }),
			},
		});
		busy = false;
		if (!result.ok) {
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
			return;
		}
		// The entry is there already, also when the person decides to stay on this page.
		open = false;
		await goto(`/admin/${adminPath(collection, result.data.key)}?locale=${locale}`);
	}
</script>

<Dialog bind:open title="New {thingOf(collection)}">
	<form id="new-entry" class="flex flex-col gap-6" onsubmit={create} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="new-title" label="Title" error={errorOf('title')}>
			{#snippet children(control)}
				<Input {...control} bind:value={title} data-autofocus required autocomplete="off" />
			{/snippet}
		</Field>
		{#if collection === PAGES}
			<Field id="new-parent" label="Parent" error={errorOf('parent')}>
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={parent}
						emptyLabel="Top level"
						placeholder="Top level"
						options={pages.map(({ key, title, place }) => ({
							value: key,
							label: `${'— '.repeat(place.depth)}${title}`,
						}))}
					/>
				{/snippet}
			</Field>
		{/if}
		{#if layouts && layouts.templates.length > 0}
			{const none = $derived(ownTitle ? `As in Pages · ${ownTitle}` : 'None')}
			<Field id="new-template" label="Template" error={errorOf('template')}>
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={
							() => template,
							(next) => {
								template = next;
								layout = DEFAULT;
							}
						}
						emptyLabel={none}
						placeholder={none}
						options={layouts!.templates.map(({ handle, title }) => ({
							value: handle,
							label: title,
						}))}
					/>
				{/snippet}
			</Field>
			{#if variants.length > 1}
				<fieldset class="flex flex-col gap-2">
					<legend class="mb-2 font-medium">Layout</legend>
					{#each variants as { handle, title } (handle)}
						<label class="flex min-h-8 cursor-pointer items-center gap-2">
							<input
								type="radio"
								name="new-layout"
								value={handle}
								bind:group={layout}
								class="size-4 accent-primary"
							/>
							{title}
						</label>
					{/each}
				</fieldset>
			{/if}
		{/if}
		{#if route}
			<Field id="new-slug" label="Slug" error={errorOf('slug')}>
				{#snippet children(control)}
					<PrefixedInput
						{...control}
						{prefix}
						value={slug}
						oninput={(event) => (ownSlug = event.currentTarget.value || undefined)}
					/>
				{/snippet}
			</Field>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="new-entry" disabled={busy}>Create {thingOf(collection)}</Button>
	{/snippet}
</Dialog>
