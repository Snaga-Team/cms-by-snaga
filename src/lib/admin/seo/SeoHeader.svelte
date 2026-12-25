<script lang="ts">
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import { isSiteSchema } from '../../schema-names.ts';
	import { tabOf, type SeoForm, type SharedTab } from './seo-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import LeaseAlerts from '../templates/LeaseAlerts.svelte';
	import SeoTabs from './SeoTabs.svelte';

	/** Above every tab with settings of the site: they are saved together. */
	let { form, current }: { form: SeoForm; current: SharedTab } = $props();
	let discarding = $state(false);
	const { may } = $derived(form.view);
	const mayAny = $derived(
		may.locales.length > 0 || may.social.locales.length > 0 || may.indexing || may.schemas,
	);

	/** Shows the first error, which can be on another tab. */
	async function save() {
		if ((await form.save()) || form.review) return;
		const [first] = Object.keys(form.errors);
		if (!first) return;
		const [name, at] = first.split('.');
		const isPart = name === 'proof' || isSiteSchema(name!);
		if (!isPart && at) form.locale = at;
		const tab = tabOf(name!);
		if (tab !== current) await goto(tab === 'general' ? '/admin/seo' : `/admin/seo/${tab}`);
		await tick();
		document.getElementById(`seo-${isPart ? first.replace(/[./]/g, '-') : name}`)?.focus();
	}
</script>

<PageHeader title="SEO settings" context="Tools">
	{#if mayAny}
		<p class="self-center text-xs text-muted-foreground" role="status">
			{form.saving ? 'Saving…' : form.dirty ? 'Unsaved changes' : ''}
		</p>
		<Button
			variant="outline"
			disabled={!form.dirty || form.saving}
			onclick={() => (discarding = true)}
		>
			Discard
		</Button>
		<Button onclick={save} disabled={!form.dirty || form.saving || !form.isMine}>
			Save changes
		</Button>
	{/if}
</PageHeader>
<SeoTabs {current} edited={form.editedTabs} />
{#if form.lease}
	<LeaseAlerts lease={form.lease} {form} thing="SEO settings" isMany />
{/if}
{#if form.message}
	<div class="mb-5"><Alert title="Your changes are not saved">{form.message}</Alert></div>
{/if}

<AlertDialog
	bind:open={discarding}
	title="Discard changes?"
	description="Everything that you have not saved in the SEO settings is lost."
	confirm="Discard"
	onconfirm={form.discard}
/>
