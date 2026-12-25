<script lang="ts">
	import { page } from '$app/state';
	import { dateFormats, dateWriter, type DateFormat } from '../../dates.ts';
	import type { AdminData } from '../../server/handle.ts';
	import { hostOf } from '../../sites.ts';
	import { siteName } from '../access/roles.ts';
	import type { SettingsForm } from './settings-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';

	let { form }: { form: SettingsForm } = $props();
	const { mayEdit, zones, primary } = $derived(form.view);
	const saved = $derived((page.data as AdminData).siteName);

	const zoneLabel = (zone: string) => zone.replaceAll('/', ' / ').replaceAll('_', ' ');
	/** A zone can have an older name in the file than in the list. */
	const zoneOptions = $derived(
		[...new Set([form.view.values.time_zone, ...zones])].map((value) => ({
			value,
			label: zoneLabel(value),
		})),
	);
	/** A day that cannot be taken for a month. */
	const formats = dateFormats.map((value) => ({
		value,
		label: dateWriter({ timeZone: 'UTC', format: value }).date('2026-12-17'),
	}));
	const [origin, ...others] = $derived(form.values.sites.map(({ locale }) => locale));
	const summary = $derived([
		{ label: 'Origin', value: `${siteName(origin!)} · ${origin}` },
		{ label: 'Primary domain', value: hostOf(primary) },
		{ label: 'Other locales', value: others.map(siteName).join(', ') || 'None' },
	]);
</script>

<div class="flex flex-col gap-4">
	<Card class="flex flex-col gap-6">
		<section class="flex flex-col gap-4 border-b pb-6" aria-labelledby="settings-project">
			<div>
				<h2 id="settings-project" class="font-display text-2xl font-semibold">Project details</h2>
				<p class="mt-1 text-muted-foreground">These settings apply across the {saved} workspace.</p>
			</div>
			<Field
				id="settings-name"
				label="Project name"
				hint="Shown in the CMS and in its emails. The website takes its name from SEO."
				error={form.errors.name}
			>
				{#snippet children(control)}
					<Input
						{...control}
						bind:value={() => form.values.name, (next) => form.set('name', String(next ?? ''))}
						readonly={!mayEdit}
						autocomplete="off"
					/>
				{/snippet}
			</Field>
		</section>
		<section class="flex flex-col gap-4" aria-labelledby="settings-dates">
			<div>
				<h2 id="settings-dates" class="font-display text-2xl font-semibold">Date and time</h2>
				<p class="mt-1 text-muted-foreground">
					Used for dates across the CMS and in form submissions.
				</p>
			</div>
			<div class="grid gap-3 sm:grid-cols-2">
				<Field id="settings-time_zone" label="Time zone" error={form.errors.time_zone}>
					{#snippet children(control)}
						<Select
							{...control}
							class="w-full"
							options={zoneOptions}
							bind:value={() => form.values.time_zone, (next) => form.set('time_zone', next)}
							disabled={!mayEdit}
						/>
					{/snippet}
				</Field>
				<Field id="settings-date_format" label="Date format" error={form.errors.date_format}>
					{#snippet children(control)}
						<Select
							{...control}
							class="w-full"
							options={formats}
							bind:value={
								() => form.values.date_format, (next) => form.set('date_format', next as DateFormat)
							}
							disabled={!mayEdit}
						/>
					{/snippet}
				</Field>
			</div>
		</section>
	</Card>
	<Card as="section" aria-labelledby="settings-sites">
		<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
			<h2 id="settings-sites" class="font-display text-2xl font-semibold">Sites</h2>
			<Button variant="outline" href="/admin/settings/sites">Manage sites</Button>
		</div>
		<dl class="mt-4 grid gap-4 sm:grid-cols-3">
			{#each summary as { label, value } (label)}
				<div>
					<dt class="text-muted-foreground">{label}</dt>
					<dd class="mt-1.5 text-base font-medium wrap-anywhere">{value}</dd>
				</div>
			{/each}
		</dl>
	</Card>
</div>
