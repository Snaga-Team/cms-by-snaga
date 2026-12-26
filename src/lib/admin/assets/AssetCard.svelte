<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { toast } from 'svelte-sonner';
	import { assetTypes, describeFont, formatSize, isImage, lacksAlt } from '../../asset-types.ts';
	import { imageFormats, siteSize } from '../../image-edit.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import type { Uses } from '../../server/assets/uses.ts';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import AssetPreview from './AssetPreview.svelte';
	import AssetUses from './AssetUses.svelte';
	import EditImage from './EditImage.svelte';
	import DescribeAsset from './DescribeAsset.svelte';
	import Rename from './Rename.svelte';

	interface Props {
		asset: AssetRow;
		/** Such as `Images / Projects`. */
		place: string;
		/** The same list without a chosen file. */
		closeHref: string;
		/** The origin locale comes first. */
		locales: string[];
		/** The next one without alt, while the list shows only those. */
		nextHref: string | undefined;
		mayManage: boolean;
		onmove: () => void;
		/** The file was deleted. */
		ongone: () => void;
	}
	let { asset, place, closeHref, locales, nextHref, mayManage, onmove, ongone }: Props = $props();

	const origin = $derived(locales[0]!);
	const noAlt = $derived(lacksAlt(asset, origin));
	const suffix = $derived(/\.[^.]*$/.exec(asset.name)?.[0] ?? '');
	let describing = $state(false);
	let editing = $state(false);
	let renaming = $state(false);
	/** An edited picture is another one on the site. */
	const site = $derived(
		asset.edit && asset.width && asset.height
			? siteSize({ width: asset.width, height: asset.height }, asset.edit)
			: undefined,
	);
	async function rename(name: string) {
		const result = await api('POST', `assets/${asset.container}/files/${asset.id}/rename`, {
			name,
			was: asset.name,
		});
		if (result.ok) {
			const taken = result.data.name !== name.trim() + suffix;
			toast.success(`Renamed to ${result.data.name}`, {
				description: taken ? 'The name you typed was taken.' : undefined,
			});
		}
		// After a refusal too: the name on the screen may be old.
		changes.assets++;
		return result;
	}

	let dialog: AssetUses;
	let used = $state.raw<number>();
	$effect(() => {
		void changes.assets;
		const { container, id } = asset;
		used = undefined;
		void api('GET', `assets/${container}/files/${id}/uses`).then((result) => {
			if (result.ok && asset.id === id) used = result.data.uses.length;
		});
	});
</script>

<Card as="section" padding={6} aria-labelledby="asset-name" class="relative">
	<AssetPreview {asset} variant="web" class="h-52" />
	<div class="mt-4 flex items-start justify-between gap-2">
		<h2 id="asset-name" class="font-display text-2xl font-semibold wrap-anywhere">{asset.name}</h2>
		<Button
			href={closeHref}
			variant="ghost"
			size="icon"
			aria-label="Close details"
			data-sveltekit-reset="false"
		>
			<X aria-hidden="true" />
		</Button>
	</div>
	<p class="mt-2 text-muted-foreground">
		{assetTypes[asset.type].label}
		{#if asset.width}/ {asset.width} × {asset.height} px{/if}
		{#if asset.font}/ {describeFont(asset.font)}{/if}
		/ {formatSize(asset.size)}
	</p>
	{#if site && asset.edit}
		<p class="mt-1 text-muted-foreground">
			On the site: {site.width} × {site.height} px / {imageFormats[asset.edit.format]}
		</p>
	{/if}
	<p class="mt-1 text-muted-foreground">{place} / Added {formatDate(asset.created)}</p>
	{#if noAlt}
		<div class="mt-4">
			<Alert variant="warning" title="Missing default alt">
				Uses without a text of their own have no description.
			</Alert>
		</div>
	{/if}
	<div class="mt-4 flex flex-wrap items-center justify-between gap-2">
		{#if isImage(asset.type) && !noAlt}
			<div class="min-w-0">
				<p class="font-medium">Default alt · {origin.toUpperCase()}</p>
				<p class="wrap-anywhere">{asset.alt?.[origin]}</p>
			</div>
		{/if}
		{#if mayManage || nextHref}
			<div class="flex flex-wrap gap-2">
				{#if mayManage}
					<Button
						variant={noAlt ? 'primary' : 'outline'}
						size="sm"
						onclick={() => (describing = true)}
					>
						Edit metadata
					</Button>
				{/if}
				{#if nextHref}
					<Button variant="outline" size="sm" href={nextHref} data-sveltekit-reset="false">
						Next image
					</Button>
				{/if}
			</div>
		{/if}
	</div>
	<div class="mt-4 flex flex-wrap gap-2">
		<Button variant="outline" size="sm" onclick={() => dialog.open('uses')}>
			Used in{used === undefined ? '' : ` (${used})`}
		</Button>
		{#if mayManage}
			<Button variant="outline" size="sm" onclick={() => (renaming = true)}>Rename</Button>
			<Button variant="outline" size="sm" onclick={onmove}>Move</Button>
			{#if isImage(asset.type) && asset.width}
				<Button variant="outline" size="sm" onclick={() => (editing = true)}>Edit image</Button>
			{/if}
			<Button variant="outline" size="sm" onclick={() => dialog.open('replace')}>
				Replace file
			</Button>
			<Button variant="ghost" size="sm" onclick={() => dialog.open('delete')}>Delete file…</Button>
		{/if}
	</div>
	<Corners />
</Card>
<AssetUses bind:this={dialog} {asset} {mayManage} {ongone} />
{#if describing}
	<DescribeAsset bind:open={describing} {asset} {locales} review={(next) => dialog.review(next)} />
{/if}
{#if editing}
	<EditImage bind:open={editing} {asset} review={(next) => dialog.review(next)} />
{/if}
{#if renaming}
	<Rename
		bind:open={renaming}
		thing="file"
		name={asset.name.slice(0, asset.name.length - suffix.length)}
		{suffix}
		send={rename}
	/>
{/if}
