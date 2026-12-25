<script lang="ts">
	import { consentCategories, providerNames, type Provider } from '../../scripts.ts';
	import { siteName } from '../access/roles.ts';
	import type { SettingsForm } from './settings-form.svelte.ts';
	import { consentLabels } from './script-labels.ts';
	import Badge from '../ui/Badge.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Label from '../ui/Label.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';
	import Alert from '../ui/Alert.svelte';
	import RowButton from '../ui/RowButton.svelte';
	import ConsentNote from './ConsentNote.svelte';

	let { form }: { form: SettingsForm } = $props();
	const { mayIntegrate, environment } = $derived(form.view);
	const { sites, integrations } = $derived(form.values);
	const site = $derived(
		sites.some(({ locale }) => locale === form.integrationSite)
			? form.integrationSite
			: sites[0]!.locale,
	);
	const { provider } = $derived(form);
	const chosen = $derived(form.integrationAt(provider, site));
	const both = $derived(
		providerNames.every((name) => {
			const { id, enabled } = form.integrationAt(name, site);
			return enabled && id.trim() !== '';
		}),
	);

	const texts: Record<
		Provider,
		{ title: string; about: string; field: string; enable: string; example: string }
	> = {
		google_analytics: {
			title: 'Google Analytics',
			about: 'Website traffic',
			field: 'Measurement ID',
			enable: 'Enable tracking',
			example: 'G-XXXXXXXXXX',
		},
		google_tag_manager: {
			title: 'Google Tag Manager',
			about: 'Manage tags for published sites',
			field: 'Container ID',
			enable: 'Enable container',
			example: 'GTM-XXXXXXX',
		},
	};
	const errorId = $derived(`integrations.${provider}.${site}.id`);
	function stateOf(name: Provider): string {
		const own = integrations.filter((one) => one.provider === name && one.id.trim() !== '');
		if (own.length === 0) return 'Not configured';
		return own.some(({ enabled }) => enabled) ? 'Configured' : 'Disabled';
	}
	const sitesOf = (name: Provider) =>
		integrations
			.filter((one) => one.provider === name && one.id.trim() !== '')
			.map((one) => siteName(one.site))
			.join(', ');
</script>

<div class="flex flex-wrap items-start gap-6">
	<div class="flex min-w-0 flex-[1.55_1_28rem] flex-col gap-4">
		{#each providerNames as name (name)}
			<section
				class={[
					'relative flex flex-col items-start gap-4 border p-5 text-card-foreground',
					name === provider ? 'border-primary bg-secondary' : 'bg-card hover:bg-secondary',
				]}
				aria-labelledby="settings-{name}"
			>
				<div class="flex w-full items-center justify-between gap-4">
					<h2 id="settings-{name}" class="font-display text-2xl font-semibold">
						<!-- The button covers the whole card. -->
						<RowButton
							outset
							aria-pressed={name === provider}
							onclick={() => (form.provider = name)}
							class="text-left"
						>
							{texts[name].title}
						</RowButton>
					</h2>
					{#if name === provider}
						<span class="text-xs font-medium" aria-hidden="true">Selected</span>
					{/if}
				</div>
				<Badge>{stateOf(name)}</Badge>
				<p>{texts[name].about}{sitesOf(name) && ` · ${sitesOf(name)}`}</p>
			</section>
		{/each}
	</div>

	<Card
		as="section"
		class="flex min-w-0 flex-[1_1_18rem] flex-col gap-4"
		aria-labelledby="settings-provider"
	>
		<h2 id="settings-provider" class="font-display text-2xl font-semibold">
			{texts[provider].title}
		</h2>
		{#key `${provider}.${site}`}
			<Field
				id="settings-{errorId}"
				label={texts[provider].field}
				error={form.errors[errorId]}
				hint={mayIntegrate ? undefined : 'Changing it needs the permission Manage integrations.'}
			>
				{#snippet children(control)}
					<Input
						{...control}
						bind:value={() => chosen.id, (next) => form.setIntegration({ id: String(next ?? '') })}
						readonly={!mayIntegrate}
						placeholder={texts[provider].example}
						autocomplete="off"
						spellcheck="false"
					/>
				{/snippet}
			</Field>
			<div class="flex items-center gap-3">
				<Switch
					id="settings-integration-enabled"
					disabled={!mayIntegrate}
					bind:checked={() => chosen.enabled, (enabled) => form.setIntegration({ enabled })}
				/>
				<Label for="settings-integration-enabled">{texts[provider].enable}</Label>
			</div>
		{/key}
		<Field id="settings-integration-site" label="Site" hint="Each site has an ID of its own.">
			{#snippet children(control)}
				<Select
					{...control}
					class="w-full"
					bind:value={() => site, (next) => (form.integrationSite = next)}
					options={sites.map(({ locale }) => ({
						value: locale,
						label: `${siteName(locale)} · ${locale}`,
					}))}
				/>
			{/snippet}
		</Field>
		<Field id="settings-integration-consent" label="Consent category">
			{#snippet children(control)}
				<Select
					{...control}
					class="w-full"
					disabled={!mayIntegrate}
					bind:value={
						() => chosen.consent,
						(next) =>
							form.setIntegration({ consent: consentCategories.find((one) => one === next)! })
					}
					options={consentCategories.map((value) => ({ value, label: consentLabels[value] }))}
				/>
			{/snippet}
		</Field>
		{#if both}
			<Alert variant="warning" title="Check duplicate tracking">
				Analytics may already be configured in this container. Then every visit is counted twice.
			</Alert>
		{/if}
		{#if chosen.enabled}
			<ConsentNote category={chosen.consent} provider={form.view.consent} what="Tracking" />
			{#if environment === 'staging'}
				<Alert variant="info" title="Off on this copy">
					Integrations load only in production. This copy is staging.
				</Alert>
			{/if}
		{/if}
	</Card>
</div>
