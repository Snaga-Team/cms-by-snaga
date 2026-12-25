<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount, tick } from 'svelte';
	import type { SettingsView } from '../../server/settings/settings-types.ts';
	import type { Provider } from '../../scripts.ts';
	import { api } from '../api.ts';
	import { SettingsForm, tabOf, type SettingsTab } from './settings-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import SettingsBranding from './SettingsBranding.svelte';
	import SettingsGeneral from './SettingsGeneral.svelte';
	import SettingsIntegrations from './SettingsIntegrations.svelte';
	import SettingsScripts from './SettingsScripts.svelte';
	import SettingsSites from './SettingsSites.svelte';
	import SitesReviewDialog from './SitesReviewDialog.svelte';
	import TabLinks from '../ui/TabLinks.svelte';

	/** The section Settings. What is not saved stays while the person goes from tab to tab. */
	let { tab }: { tab: SettingsTab } = $props();
	let form = $state.raw<SettingsForm>();
	let failure = $state('');
	let discarding = $state(false);

	const addressOf = (tab: SettingsTab) =>
		tab === 'general' ? '/admin/settings' : `/admin/settings/${tab}`;
	const tabs = [
		{ value: 'general', label: 'General' },
		{ value: 'sites', label: 'Sites' },
		{ value: 'branding', label: 'Branding' },
		{ value: 'integrations', label: 'Integrations' },
		{ value: 'scripts', label: 'Custom scripts' },
	] as const;

	async function load() {
		failure = '';
		const result = await api('GET', 'settings');
		if (result.ok) form = new SettingsForm(result.data);
		else failure = result.message;
	}
	onMount(() => void load());

	/** Shows the first mistake, which can be on another tab. */
	async function save(answer?: { seen: string; redirect: boolean }): Promise<boolean> {
		if (!form || (await form.save(answer))) return true;
		const names = Object.keys(form.errors);
		const first = names.find((name) => tabOf(name) === tab) ?? names[0];
		if (!first) return false;
		// The fields of the tab Sites are those of one language.
		if (first.startsWith('sites.')) form.locale = first.split('.')[1]!;
		const [name, key, site] = first.split('.');
		if (name === 'scripts' && key) form.scriptId = key;
		if (name === 'integrations' && site) {
			form.provider = key as Provider;
			form.integrationSite = site;
		}
		if (tabOf(first) !== tab) await goto(addressOf(tabOf(first)));
		await tick();
		document.getElementById(`settings-${first}`)?.focus();
		return false;
	}
</script>

<PageHeader title="Settings" context="Project">
	{#if form && (form.view.mayEdit || form.view.mayIntegrate || form.view.mayScript)}
		<p class="self-center text-xs text-muted-foreground" role="status">
			{#if form.saving}
				Saving…
			{:else if form.editedTabs.size > 1}
				Changes in {form.editedTabs.size} tabs
			{:else if form.dirty}
				Unsaved changes
			{/if}
		</p>
		<Button
			variant="outline"
			disabled={!form.dirty || form.saving}
			onclick={() => (discarding = true)}
		>
			Discard
		</Button>
		<Button onclick={() => void save()} disabled={!form.dirty || form.saving}>Save changes</Button>
	{/if}
</PageHeader>

<TabLinks
	label="Settings"
	tabs={tabs.map((one) => ({ ...one, href: addressOf(one.value) }))}
	current={tab}
	row
>
	{#snippet after(value)}
		{#if form?.editedTabs.has(value)}
			<span class="ml-1.5 size-1.5 bg-primary" aria-hidden="true"></span>
			<span class="sr-only">, unsaved changes</span>
		{/if}
	{/snippet}
</TabLinks>

{#if form}
	{#if form.message}
		<div class="mb-5"><Alert title="Your changes are not saved">{form.message}</Alert></div>
	{/if}
	{#if tab === 'branding'}
		<SettingsBranding {form} />
	{:else if tab === 'sites'}
		<SettingsSites {form} />
	{:else if tab === 'integrations'}
		<SettingsIntegrations {form} />
	{:else if tab === 'scripts'}
		<SettingsScripts {form} />
	{:else}
		<SettingsGeneral {form} />
	{/if}
	{#if form.review}
		<SitesReviewDialog
			review={form.review}
			onclose={() => form && (form.review = undefined)}
			onsave={(answer) => void save(answer)}
		/>
	{/if}
	<AlertDialog
		bind:open={discarding}
		title="Discard changes?"
		description="Everything that you have not saved on all tabs of Settings is lost."
		confirm="Discard"
		onconfirm={form.discard}
	/>
	<LeaveGuard
		dirty={form.dirty}
		thing="page"
		title="Save changes before you leave?"
		description="You have changes in Settings that are not saved."
		stays={(to) =>
			/^\/admin\/settings(\/(sites|branding|integrations|scripts))?$/.test(to.pathname)}
		onsave={() => save()}
	/>
{:else if failure}
	<Alert title="The settings did not load">
		<p>{failure}</p>
		<Button variant="outline" size="sm" class="mt-2" onclick={load}>Try again</Button>
	</Alert>
{:else}
	<Skeleton class="h-80 w-full" />
{/if}
