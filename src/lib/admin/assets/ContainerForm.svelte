<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { assetTypeNames, assetTypes } from '../../asset-types.ts';
	import type { DiskRow } from '../../server/assets/assets-types.ts';
	import type { ContainerSettings } from '../../server/assets/container-changes.ts';
	import { api, type FieldError } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import { handleFrom } from '../handle-from.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import Select from '../ui/Select.svelte';

	/** The parent makes a new dialog for every opening. */
	interface Props {
		open: boolean;
		disks: DiskRow[];
		/** The container as it is now. Without it the dialog makes a new one. */
		settings?: ContainerSettings | undefined;
		onsaved: (handle: string) => void;
	}
	let { open = $bindable(), disks, settings, onsaved }: Props = $props();

	const was = untrack(() => settings);
	const locked = was?.locked;
	let title = $state(was?.container.title ?? '');
	let ownHandle = $state(was?.container.handle);
	let ownRoot = $state(was?.container.root);
	let disk = $state(was?.container.disk ?? 'site');
	let types = $state<string[]>(was?.container.types ?? ['jpeg', 'png', 'webp', 'avif']);
	let maxSize = $state(String(was?.container.maxSize ?? 20));
	let format = $state<string>(was?.container.format ?? 'webp');
	let busy = $state(false);
	let message = $state('');
	let errors = $state.raw<FieldError[]>([]);

	const handle = $derived(ownHandle ?? handleFrom(title));
	const root = $derived(ownRoot ?? handle);
	const errorOf = (name: string) => errors.find((error) => error.handle === name)?.message;
	const driver = { local: 'Local', s3: 'S3' };
	const diskLabel = (one: DiskRow) => `${one.title} · ${driver[one.driver]}`;
	const location = $derived.by(() => {
		const known = disks.find((one) => one.handle === disk);
		return `${known ? diskLabel(known) : disk} / ${root}/`;
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = [];
		const wanted = {
			title,
			handle,
			disk,
			root,
			types,
			maxSize: Number(maxSize.trim().replace(',', '.') || NaN),
			format,
		};
		const result = await (was
			? api('PUT', `assets/${was.container.handle}`, {
					...wanted,
					seen: was.seen,
				})
			: api('POST', 'assets', wanted));
		busy = false;
		if (!result.ok) {
			errors = result.errors;
			message = result.errors.length > 0 ? '' : result.message;
			const first = result.errors[0]?.handle;
			if (first) document.getElementById(`container-${first}`)?.focus();
			return;
		}
		toast.success(was ? `${title.trim()} saved` : `${title.trim()} created`);
		changes.assets++;
		open = false;
		onsaved(result.data.handle);
	}
</script>

<Dialog
	bind:open
	title={was ? 'Edit container' : 'Create container'}
	class={was ? 'max-w-128' : 'max-w-137'}
	{...was
		? {
				description: ['Changes apply to new uploads.', locked?.place].filter(Boolean).join(' '),
			}
		: {}}
>
	<form id="container-form" class="grid gap-4 sm:grid-cols-2" onsubmit={save} novalidate>
		{#if message}<div class="sm:col-span-2"><Alert>{message}</Alert></div>{/if}
		{#if locked?.place}
			<Caption verbatim class="wrap-anywhere sm:col-span-2">{location}</Caption>
		{/if}
		<Field
			id="container-title"
			label="Name"
			error={errorOf('title')}
			class={locked?.place && 'sm:col-span-2'}
		>
			{#snippet children(control)}
				<Input {...control} bind:value={title} data-autofocus required autocomplete="off" />
			{/snippet}
		</Field>
		{#if !locked?.place}
			<Field
				id="container-handle"
				label="Handle"
				error={errorOf('handle')}
				{...locked?.handle ? { hint: locked.handle } : {}}
			>
				{#snippet children(control)}
					<Input
						{...control}
						value={handle}
						oninput={(event) => (ownHandle = event.currentTarget.value || undefined)}
						readonly={locked?.handle !== undefined}
						required
						autocomplete="off"
						spellcheck={false}
					/>
				{/snippet}
			</Field>
			<Field id="container-disk" label="Disk" error={errorOf('disk')}>
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={disk}
						options={disks.map((one) => ({ value: one.handle, label: diskLabel(one) }))}
					/>
				{/snippet}
			</Field>
			<Field id="container-root" label="Root folder" error={errorOf('root')}>
				{#snippet children(control)}
					<Input
						{...control}
						value={root}
						oninput={(event) => (ownRoot = event.currentTarget.value || undefined)}
						required
						autocomplete="off"
						spellcheck={false}
					/>
				{/snippet}
			</Field>
		{/if}
		<Field id="container-types" label="Allowed types" error={errorOf('types')}>
			{#snippet children(control)}
				<MultiSelect
					{...control}
					bind:value={types}
					options={assetTypeNames.map((type) => ({ value: type, label: assetTypes[type].label }))}
				/>
			{/snippet}
		</Field>
		<Field id="container-maxSize" label="Max file size, MB" error={errorOf('maxSize')}>
			{#snippet children(control)}
				<Input {...control} bind:value={maxSize} inputmode="decimal" required autocomplete="off" />
			{/snippet}
		</Field>
		<Field
			id="container-format"
			label="Optimization"
			error={errorOf('format')}
			class="sm:col-span-2"
		>
			{#snippet children(control)}
				<Select
					{...control}
					bind:value={format}
					options={[
						{ value: 'webp', label: 'Web · 2400 px · WebP · 80%' },
						{ value: 'avif', label: 'Web · 2400 px · AVIF · 80%' },
					]}
				/>
			{/snippet}
		</Field>
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="container-form" disabled={busy}>
			{was ? 'Save changes' : 'Create container'}
		</Button>
	{/snippet}
</Dialog>
