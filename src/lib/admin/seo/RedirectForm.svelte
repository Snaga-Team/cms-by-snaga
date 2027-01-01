<script lang="ts" module>
	import type { RedirectStatus } from '../../server/seo/redirect-schemas.ts';

	export const types: Record<RedirectStatus, string> = {
		301: '301 · Permanent',
		302: '302 · Temporary',
		307: '307 · Temporary, keep method',
		308: '308 · Permanent, keep method',
		404: '404 · Not found',
		410: '410 · Gone',
	};
</script>

<script lang="ts">
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import type { RedirectRow } from '../../server/seo/seo-types.ts';
	import { api } from '../api.ts';
	import { showAddress } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Label from '../ui/Label.svelte';
	import PagePicker from '../ui/PagePicker.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		/** Undefined for a new one. */
		redirect?: RedirectRow | undefined;
		/** The list has to be read again. */
		onchanged: () => void;
	}
	let { open = $bindable(), redirect, onchanged }: Props = $props();

	// The parent makes a new dialog for every opening.
	const before = initially(() => ({
		from: redirect ? showAddress(redirect.from) : '',
		type: String(redirect?.status ?? 301),
		kind: redirect?.url === undefined ? 'page' : 'url',
		// A page that is gone from the site has to be chosen again.
		page: (redirect?.page !== undefined && redirect.to) || '',
		url: redirect?.url === undefined ? '' : showAddress(redirect.url),
		enabled: redirect?.state !== 'disabled',
	}));
	let form = $state({ ...before });
	let errors = $state.raw<Record<string, string>>({});
	let message = $state('');
	let busy = $state(false);

	const leads = $derived(Number(form.type) < 400);
	const siteName = $derived((page.data as { siteName: string }).siteName);

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		errors = {};
		const to = form.kind === 'page' ? form.page : form.url;
		const wasTo = before.kind === 'page' ? before.page : before.url;
		const status = Number(form.type);
		const result = redirect
			? await api('PUT', 'seo/redirects', {
					was: { from: redirect.from, seen: redirect.seen },
					// Only what is different: an untouched automatic one stays automatic.
					...(form.from !== before.from && { from: form.from }),
					...(form.type !== before.type && { status }),
					...(leads && (form.kind !== before.kind || to !== wasTo) && { to }),
					...(form.enabled !== before.enabled && { enabled: form.enabled }),
				})
			: await api('POST', 'seo/redirects', {
					from: form.from,
					status,
					enabled: form.enabled,
					...(leads && { to }),
				});
		busy = false;
		if (result.ok) {
			toast.success(redirect ? 'Redirect saved' : 'Redirect created');
			// First: the parent takes the props away with the dialog.
			onchanged();
			open = false;
			return;
		}
		errors = Object.fromEntries(result.errors.map(({ handle, message }) => [handle, message]));
		const isShown = errors['from'] !== undefined || (leads && errors['to'] !== undefined);
		message = isShown ? '' : result.message;
		if (result.status === 409 || result.status === 404) onchanged();
		await tick();
		document.getElementById(errors['from'] ? 'redirect-from' : 'redirect-to')?.focus();
	}
</script>

<Dialog bind:open title={redirect ? 'Edit redirect' : 'New redirect'} description={siteName}>
	<form id="redirect-form" class="flex flex-col gap-5" onsubmit={save} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="redirect-from" label="From" error={errors['from']}>
			{#snippet children(control)}
				<Input
					{...control}
					bind:value={form.from}
					data-autofocus
					placeholder="/old-address"
					autocomplete="off"
					autocapitalize="off"
					spellcheck={false}
				/>
			{/snippet}
		</Field>
		<Field
			id="redirect-type"
			label="Type"
			hint={leads ? undefined : 'Visitors get this status and no destination.'}
		>
			{#snippet children(control)}
				<Select
					{...control}
					class="w-full"
					bind:value={form.type}
					options={Object.entries(types).map(([value, label]) => ({ value, label }))}
				/>
			{/snippet}
		</Field>
		{#if leads}
			<div>
				<Tabs
					label="Destination"
					value={form.kind}
					tabs={[
						{ value: 'page', label: 'Entry' },
						{ value: 'url', label: 'URL' },
					]}
					onchange={(kind) => {
						form.kind = kind;
						errors = {};
					}}
				>
					{#if form.kind === 'page'}
						<Field
							id="redirect-to"
							label="Destination"
							error={errors['to']}
							hint={redirect?.state === 'missing' && !form.page
								? 'The page it led to is not on the site now. The redirect works again when the page is back.'
								: 'The redirect follows the page when its address changes.'}
						>
							{#snippet children(control)}
								<PagePicker {...control} bind:value={form.page} title={redirect?.page} />
							{/snippet}
						</Field>
					{:else}
						<Field id="redirect-to" label="To" error={errors['to']}>
							{#snippet children(control)}
								<Input
									{...control}
									bind:value={form.url}
									placeholder="/address or https://…"
									autocomplete="off"
									autocapitalize="off"
									spellcheck={false}
								/>
							{/snippet}
						</Field>
					{/if}
				</Tabs>
			</div>
		{/if}
		<div class="flex items-center gap-3">
			<Switch id="redirect-enabled" bind:checked={form.enabled} />
			<Label for="redirect-enabled">Enabled</Label>
		</div>
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="redirect-form" disabled={busy}>Save redirect</Button>
	{/snippet}
</Dialog>
