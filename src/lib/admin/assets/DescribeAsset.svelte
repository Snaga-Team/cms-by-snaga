<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { assetTypes, describeFont, formatSize, isImage } from '../../asset-types.ts';
	import type { AssetDescription } from '../../server/assets/asset-details-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { formatDate } from '../format.ts';
	import { adoptTexts, editedTexts, flatTexts } from '../localized.ts';
	import type { Values } from '../../merge.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import LocaleTabs from '../ui/LocaleTabs.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import type { AssetChange } from './AssetUses.svelte';
	import AssetVersions from './AssetVersions.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		asset: AssetRow;
		/** The origin locale comes first. */
		locales: string[];
		review: (change: AssetChange) => void;
	}
	let { open = $bindable(), asset, locales, review }: Props = $props();

	const names = ['title', 'description', 'alt'] as const;
	type Name = (typeof names)[number];
	const origin = $derived(locales[0]!);
	const path = $derived(`assets/${asset.container}/files/${asset.id}/description` as const);

	// The dialog is made anew each time it opens.
	let locale = $state(initially(() => locales[0]!));
	let loaded = $state.raw<ApiResult<AssetDescription>>();
	/** As the server last gave it, and with the edits of the person. Keys are `alt.en`. */
	let base = $state.raw<Values>({});
	let values = $state<Values>({});
	let seen = '';
	let errors = $state.raw<Record<string, string>>({});
	let message = $state('');
	let busy = $state(false);
	let showsVersions = $state(false);

	const flat = ({ title, description, alt }: AssetDescription) =>
		flatTexts({ title, description, alt });
	const text = (name: Name, at: string) => String(values[`${name}.${at}`] ?? '');
	const isFilled = (at: string) => names.some((name) => text(name, at).trim() !== '');

	async function load() {
		loaded = undefined;
		const next = await api('GET', path);
		if (next.ok) {
			base = flat(next.data);
			values = { ...base };
			seen = next.data.seen;
		}
		loaded = next;
	}
	void load();

	/** Takes what is on the server now and keeps the edits of the person. Returns who else edited. */
	function adopt(current: AssetDescription): Record<string, string> {
		const theirs = flat(current);
		const merged = adoptTexts(base, $state.snapshot(values), theirs);
		base = theirs;
		values = merged.values;
		seen = current.seen;
		return merged.clashes;
	}
	/** The version lives in the same file as the texts. */
	async function onrestored() {
		const next = await api('GET', path);
		if (next.ok) errors = adopt(next.data);
	}

	async function showErrors(next: Record<string, string>) {
		errors = next;
		const [first] = Object.keys(next);
		if (!first) return;
		const [name, at] = first.split('.');
		if (locales.includes(at!)) locale = at!;
		await tick();
		document.getElementById(`asset-${name}`)?.focus();
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		const sent = editedTexts(base, values);
		if (Object.keys(sent).length === 0) {
			open = false;
			return;
		}
		busy = true;
		const result = await api('PUT', path, { seen, changes: sent });
		busy = false;
		if (result.ok) {
			open = false;
			toast.success(`${asset.name} saved`);
			changes.assets++;
			return;
		}
		if (result.status === 409) {
			const { current } = result.details as { current: AssetDescription };
			message =
				'Someone else changed this file meanwhile. Their changes are here now. Check the texts and save again.';
			await showErrors(adopt(current));
			return;
		}
		message = result.errors.length > 0 ? '' : result.message;
		await showErrors(
			Object.fromEntries(
				result.errors.map(({ handle, message }) => [handle.replace(/^changes\./, ''), message]),
			),
		);
	}
</script>

<Dialog bind:open title={asset.name} description="Used wherever a place has no text of its own.">
	{#if loaded && !loaded.ok}
		<TableState title="Unable to load the file" message={loaded.message} onretry={load} />
	{:else}
		<form id="describe-asset" onsubmit={save} novalidate>
			{#if isImage(asset.type) || asset.font}<AssetPreview
					{asset}
					variant="web"
					class="mb-4 h-38"
				/>{/if}
			<p class="text-muted-foreground">
				{assetTypes[asset.type].label}
				{#if asset.width}/ {asset.width} × {asset.height} px{/if}
				{#if asset.font}/ {describeFont(asset.font)}{/if}
				/ {formatSize(asset.size)}
			</p>
			<div class="mt-1 mb-4 flex flex-wrap items-center justify-between gap-2">
				<p class="text-muted-foreground">
					Added {loaded?.ok && loaded.data.by ? `by ${loaded.data.by} / ` : ''}{formatDate(
						asset.created,
					)}
				</p>
				<Button variant="ghost" size="sm" onclick={() => (showsVersions = true)}>
					Version history
				</Button>
			</div>
			{#if message}<div class="mb-4"><Alert variant="warning">{message}</Alert></div>{/if}
			{#if !loaded}
				<Skeleton class="h-48 w-full" />
			{:else}
				<LocaleTabs {locales} bind:locale {isFilled}>{@render fields()}</LocaleTabs>
			{/if}
		</form>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="describe-asset" disabled={busy || !loaded?.ok}>
			Save metadata
		</Button>
	{/snippet}
</Dialog>
{#if showsVersions}
	<AssetVersions bind:open={showsVersions} {asset} {review} {onrestored} />
{/if}

{#snippet fields()}
	<div class="flex flex-col gap-4">
		{@render field('title', 'Title')}
		{@render field('description', 'Description')}
		{#if isImage(asset.type)}{@render field('alt', 'Default alt')}{/if}
	</div>
{/snippet}

{#snippet field(name: Name, label: string)}
	{const key = $derived(`${name}.${locale}`)}
	{const inherited = $derived(locale === origin ? '' : text(name, origin))}
	{const Control = $derived(name === 'description' ? Textarea : Input)}
	<Field
		id="asset-{name}"
		{label}
		error={errors[key]}
		hint={inherited && !text(name, locale)
			? `Empty: the ${origin.toUpperCase()} text is used`
			: name === 'alt' && locale === origin
				? 'Optional. Says what the picture shows'
				: undefined}
	>
		{#snippet children(control)}
			<Control
				{...control}
				lang={locale}
				placeholder={inherited}
				autocomplete="off"
				bind:value={() => text(name, locale), (next: string) => (values[key] = next)}
			/>
		{/snippet}
	</Field>
{/snippet}
