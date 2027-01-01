<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import FileText from '@lucide/svelte/icons/file-text';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import {
		acceptedFiles,
		assetTypes,
		describeFont,
		formatSize,
		isFont,
		isImage,
		listTypes,
	} from '../../asset-types.ts';
	import type { AssetList } from '../../server/assets/assets-types.ts';
	import type { Container } from '../../server/assets/asset-schemas.ts';
	import { api } from '../api.ts';
	import { count } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import { uploads, type UploadItem } from './uploads.svelte.ts';

	interface Props {
		containers: Container[];
		/** Set for a field: files go to its container, into this folder or one inside it. */
		within?: string;
	}
	let { containers, within }: Props = $props();

	/** Of the chosen container. Undefined while they load. */
	let folders = $state.raw<string[]>();
	$effect(() => {
		const handle = uploads.container?.handle;
		if (!handle || !uploads.shown || uploads.started) return;
		folders = undefined;
		void api('GET', `assets?container=${handle}&size=1`).then((result) => {
			if (result.ok && uploads.container?.handle === handle) folders = result.data.folders;
		});
	});

	let input = $state<HTMLInputElement>();
	let dragged = $state(false);

	const container = $derived(uploads.container);
	const sent = $derived(uploads.items.filter(({ state }) => state !== 'refused').length);
	const failed = $derived(uploads.items.filter(({ state }) => state === 'failed'));
	const undecided = $derived(uploads.items.some(({ state }) => state === 'duplicate'));
	const place = $derived(uploads.folder.split('/').pop() || (container?.title ?? ''));
	const title = $derived(
		!uploads.started
			? `Upload to ${place}`
			: uploads.running
				? `Uploading ${count(sent, 'file')}`
				: `${uploads.ready.length} of ${count(uploads.items.length, 'file')} ready`,
	);

	function choose(files: FileList | null | undefined) {
		if (files) uploads.add(files);
	}
	const isFailed = ({ state }: UploadItem) => state === 'refused' || state === 'failed';

	function describe({ state, file, progress, message, asset }: UploadItem): string {
		switch (state) {
			case 'waiting':
				return uploads.started ? 'Waiting' : formatSize(file.size);
			case 'sending':
				return `Uploading · ${progress}%`;
			case 'optimizing':
				return 'Optimizing';
			case 'ready':
				return asset
					? [
							assetTypes[asset.type].label,
							asset.width && `${asset.width} × ${asset.height} px`,
							asset.font && describeFont(asset.font),
							formatSize(asset.size),
						]
							.filter(Boolean)
							.join(' / ')
					: 'Ready';
			case 'duplicate':
				return `Identical file found: ${[containers.find((c) => c.handle === asset?.container)?.title, ...(asset?.folder.split('/') ?? []), asset?.name].filter(Boolean).join(' / ')}`;
			default:
				return message;
		}
	}
</script>

<Dialog
	bind:open={uploads.shown}
	{title}
	description={uploads.running
		? 'You can close this window. The upload goes on.'
		: !uploads.started && container?.types.some(isImage)
			? 'Pictures get a WebP version of up to 2400 px. The original stays.'
			: undefined}
	class="max-w-125"
>
	<div class="flex flex-col gap-4">
		{#if !uploads.started}
			<div class="grid gap-3 sm:grid-cols-2">
				<Field id="upload-container" label="Container">
					{#snippet children(control)}
						<Select
							{...control}
							class="w-full"
							value={container?.handle ?? ''}
							disabled={within !== undefined}
							options={containers.map(({ handle, title }) => ({ value: handle, label: title }))}
							onchange={(handle) => uploads.moveTo(containers.find((c) => c.handle === handle)!)}
						/>
					{/snippet}
				</Field>
				<Field id="upload-folder" label="Folder">
					{#snippet children(control)}
						<Select
							{...control}
							class="w-full"
							bind:value={uploads.folder}
							placeholder={container?.title}
							emptyLabel={within ? undefined : container?.title}
							disabled={!folders}
							options={(folders ?? [])
								.filter((path) => !within || `${path}/`.startsWith(`${within}/`))
								.map((path) => ({ value: path, label: path.replaceAll('/', ' / ') }))}
						/>
					{/snippet}
				</Field>
			</div>
			<!-- The button does the same for the keyboard. -->
			<div
				role="group"
				aria-label="Files to upload"
				class={[
					'flex flex-col items-center gap-3 border-dashed bg-secondary px-4 py-6 text-center hover:border-primary',
					dragged ? 'border-2 border-primary' : 'border border-input',
				]}
				ondragover={(event) => {
					event.preventDefault();
					dragged = true;
				}}
				ondragleave={(event) => {
					if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dragged = false;
				}}
				ondrop={(event) => {
					event.preventDefault();
					dragged = false;
					choose(event.dataTransfer?.files);
				}}
			>
				<p class="text-base font-medium">
					{dragged ? 'Release to add files' : 'Drop files here'}
				</p>
				{#if container}
					<p>
						{listTypes(container.types)} · {formatSize(container.maxSize * 1024 * 1024)} per file
					</p>
				{/if}
				<Button variant="outline" size="sm" data-autofocus onclick={() => input?.click()}>
					Choose files
				</Button>
				<input
					bind:this={input}
					type="file"
					multiple
					hidden
					accept={container && acceptedFiles(container.types)}
					onchange={(event) => {
						choose(event.currentTarget.files);
						// The same file can be chosen again after it was removed.
						event.currentTarget.value = '';
					}}
				/>
			</div>
			{#if container?.types.some(isFont)}
				<p class="text-muted-foreground">
					A font on the site can be downloaded by any visitor, and the file is kept in the Git of
					the site. Check that its license allows both.
				</p>
			{/if}
		{/if}

		{#if uploads.items.length > 0}
			<ul class="flex flex-col gap-2" aria-label="Files">
				{#each uploads.items as item (item.id)}
					<li
						class={[
							'flex flex-wrap items-center gap-3 border p-3',
							isFailed(item) && 'border-destructive',
						]}
					>
						<div
							class={[
								'flex size-10 shrink-0 items-center justify-center',
								isFailed(item)
									? 'bg-destructive-subtle text-destructive-subtle-foreground'
									: 'bg-secondary text-muted-foreground',
							]}
						>
							{#if isFailed(item)}
								<CircleAlert class="size-5" aria-hidden="true" />
							{:else if item.state === 'optimizing'}
								<LoaderCircle
									class="size-5 animate-spin motion-reduce:animate-none"
									aria-hidden="true"
								/>
							{:else if item.preview}
								<img src={item.preview} alt="" class="size-full object-cover" />
							{:else}
								<FileText class="size-5" aria-hidden="true" />
							{/if}
						</div>
						<div class="min-w-0 flex-1">
							<p class="truncate font-medium" title={item.file.name}>{item.file.name}</p>
							<p
								class={[
									'text-xs wrap-anywhere',
									isFailed(item) ? 'text-danger-text' : 'text-muted-foreground',
								]}
							>
								{describe(item)}
							</p>
							{#if item.state === 'sending'}
								<div
									role="progressbar"
									aria-label={item.file.name}
									aria-valuenow={item.progress}
									aria-valuemin={0}
									aria-valuemax={100}
									class="mt-1 h-1 bg-muted"
								>
									<div class="h-full bg-primary" style:width="{item.progress}%"></div>
								</div>
							{/if}
						</div>
						{#if item.state === 'ready'}
							<Check class="size-5 text-success-text" aria-label="Ready" />
						{:else if item.state === 'duplicate'}
							<div class="flex gap-2">
								<Button
									variant="outline"
									size="sm"
									aria-label="Upload {item.file.name} anyway"
									disabled={uploads.running}
									onclick={() => uploads.resolve(item, 'copy')}
								>
									Upload anyway
								</Button>
								<Button
									size="sm"
									aria-label="Use existing instead of {item.file.name}"
									onclick={() => uploads.resolve(item, 'existing')}
								>
									Use existing
								</Button>
							</div>
						{:else if !uploads.started}
							<Button
								variant="outline"
								size="sm"
								aria-label="Remove {item.file.name}"
								onclick={() => uploads.remove(item)}
							>
								Remove
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
	{#snippet footer()}
		{#if !uploads.started}
			<Button variant="outline" onclick={() => (uploads.shown = false)}>Cancel</Button>
			<Button disabled={uploads.waiting.length === 0} onclick={() => void uploads.start()}>
				{uploads.waiting.length > 0 ? `Upload ${count(uploads.waiting.length, 'file')}` : 'Upload'}
			</Button>
		{:else if uploads.running}
			<Button variant="outline" onclick={() => uploads.stop()}>Stop unfinished uploads</Button>
			<Button onclick={() => (uploads.shown = false)}>Run in background</Button>
		{:else}
			<Button
				variant={failed.length > 0 || undecided ? 'outline' : 'primary'}
				onclick={() => (uploads.shown = false)}
			>
				Close
			</Button>
			{#if failed.length > 0}
				<Button onclick={() => uploads.retry(failed)}>
					Retry {failed.length === 1 ? failed[0]!.file.name : count(failed.length, 'file')}
				</Button>
			{/if}
		{/if}
	{/snippet}
</Dialog>
