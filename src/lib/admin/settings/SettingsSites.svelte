<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import type { DeletedSite } from '../../server/settings/settings-types.ts';
	import { homeOf, hostOf, type Site } from '../../sites.ts';
	import { count, daysUntil } from '../format.ts';
	import { siteName } from '../access/roles.ts';
	import { normalSite, type SettingsForm } from './settings-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Table from '../ui/Table.svelte';
	import AddSite from './AddSite.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import RowButton from '../ui/RowButton.svelte';

	let { form }: { form: SettingsForm } = $props();
	const { mayEdit, primary } = $derived(form.view);
	const { sites } = $derived(form.values);
	const { origin } = $derived(form);
	const selected = $derived(sites.find(({ locale }) => locale === form.locale) ?? sites[0]!);
	const { locale } = $derived(selected);
	const isOrigin = $derived(locale === origin);
	const hasDomain = $derived(selected.domain !== undefined);
	/** Those that the draft brings back are already in the list above. */
	const deleted = $derived(
		form.view.deleted.filter((gone) => !sites.some((site) => site.locale === gone.locale)),
	);

	let adding = $state(false);
	let doomed = $state.raw<DeletedSite>();
	let erasing = $state(false);
	let failure = $state('');

	const label = (locale: string) => `${siteName(locale)} · ${locale}`;
	const prefixFor = (locale: string) => `/${locale.toLowerCase()}`;
	function placeOf(site: Site): string {
		const { domain, prefix } = normalSite(site);
		if (domain !== undefined) return hostOf(domain) || 'No domain yet';
		return prefix || (site.locale === origin ? hostOf(primary) : 'No prefix yet');
	}
	const url = $derived.by(() => {
		const { domain, ...site } = normalSite(selected);
		if (domain !== undefined) return domain && homeOf({ ...site, domain });
		return primary + (site.prefix || '/');
	});
	const hasError = (locale: string) =>
		Object.keys(form.errors).some((key) => key.startsWith(`sites.${locale}.`));

	async function erase(locale: string) {
		failure = (await form.erase(locale)) ?? '';
	}
</script>

<div class="flex flex-wrap items-start gap-6">
	<div class="flex min-w-0 flex-[2.5_1_28rem] flex-col gap-6">
		<Card as="section" class="flex flex-col gap-4" aria-labelledby="settings-sites">
			<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<h2 id="settings-sites" class="font-display text-2xl font-semibold">Sites</h2>
				{#if mayEdit}
					<Button variant="outline" onclick={() => (adding = true)}>
						<Plus aria-hidden="true" />
						Add site
					</Button>
				{/if}
			</div>
			<Table label="Sites" plain>
				{#snippet head()}
					<th>Site</th>
					<th>Address</th>
					<th>Role</th>
					<th><span class="sr-only">Actions</span></th>
				{/snippet}
				{#each sites as site (site.locale)}
					<tr class={['relative hover:bg-secondary', site.locale === locale && 'bg-secondary']}>
						<td>
							<RowButton
								aria-pressed={site.locale === locale}
								onclick={() => (form.locale = site.locale)}
							>
								{label(site.locale)}
								{#if hasError(site.locale)}<span class="sr-only">, has mistakes</span>{/if}
							</RowButton>
						</td>
						<td class={hasError(site.locale) ? 'text-danger-text' : 'text-muted-foreground'}>
							{placeOf(site)}
						</td>
						<td class="text-muted-foreground">
							{site.locale === origin ? 'Origin' : 'Translation'}
						</td>
						<td class="relative z-1 w-12">
							{#if mayEdit && site.locale !== origin}
								<ActionsMenu label="Actions for {siteName(site.locale)}">
									<MenuItem danger onSelect={() => form.removeSite(site.locale)}>
										Delete site
									</MenuItem>
								</ActionsMenu>
							{/if}
						</td>
					</tr>
				{/each}
			</Table>
			<p class="text-muted-foreground">
				{siteName(origin)} is the origin. Other languages inherit missing values from it.
			</p>
		</Card>

		{#if deleted.length > 0}
			<Card as="section" class="flex flex-col gap-4" aria-labelledby="settings-deleted-sites">
				<div>
					<h2 id="settings-deleted-sites" class="font-display text-2xl font-semibold">
						Deleted sites
					</h2>
					<p class="mt-1 text-muted-foreground">
						A restored language comes back with its translations and its pages.
					</p>
				</div>
				{#if failure}<Alert title="The language is not deleted">{failure}</Alert>{/if}
				<ul class="border">
					{#each deleted as gone (gone.locale)}
						<li
							class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2 last:border-b-0"
						>
							<div class="min-w-0 flex-1">
								<p class="font-medium">{label(gone.locale)}</p>
								<p class="text-muted-foreground">
									{count(daysUntil(gone.expires), 'day')} left
								</p>
							</div>
							{#if mayEdit}
								<Button
									variant="outline"
									size="sm"
									aria-label="Restore {siteName(gone.locale)}"
									onclick={() => {
										const { expires: _, ...site } = gone;
										form.addSite(site);
									}}
								>
									Restore
								</Button>
								<Button
									variant="ghost"
									size="sm"
									class="text-danger-text"
									aria-label="Delete {siteName(gone.locale)} permanently"
									onclick={() => {
										doomed = gone;
										erasing = true;
									}}
								>
									Delete permanently
								</Button>
							{/if}
						</li>
					{/each}
				</ul>
			</Card>
		{/if}
	</div>

	<Card
		as="section"
		class="flex min-w-0 flex-[1_1_18rem] flex-col gap-4"
		aria-labelledby="settings-site"
	>
		<div class="border-b pb-4">
			<Caption tracked>
				Selected site / {locale}
			</Caption>
			<h2 id="settings-site" class="mt-1 font-display text-2xl font-semibold">
				{siteName(locale)}
			</h2>
		</div>
		{#key locale}
			<Field
				id="settings-sites.{locale}.locale"
				label="Locale"
				hint={isOrigin ? undefined : 'To use another language, add a site.'}
				error={form.errors[`sites.${locale}.locale`]}
			>
				{#snippet children(control)}
					<Select
						{...control}
						class="w-full"
						value={locale}
						options={[{ value: locale, label: label(locale) }]}
						disabled
					/>
				{/snippet}
			</Field>
			<Field
				id="settings-site-type"
				label="Address type"
				hint={isOrigin ? 'The server sets the domain of the origin.' : undefined}
			>
				{#snippet children(control)}
					<Select
						{...control}
						class="w-full"
						bind:value={
							() => (hasDomain ? 'domain' : 'prefix'),
							(type) =>
								form.setSite(
									locale,
									type === 'domain'
										? { prefix: '', domain: '' }
										: { prefix: prefixFor(locale), domain: undefined },
								)
						}
						options={[
							{ value: 'prefix', label: 'URL prefix' },
							{ value: 'domain', label: 'Own domain' },
						]}
						disabled={!mayEdit || isOrigin}
					/>
				{/snippet}
			</Field>
			{#if hasDomain}
				<Field
					id="settings-sites.{locale}.domain"
					label="Domain"
					hint="Point the domain at this server first. For forms, a developer adds it to trustedOrigins."
					error={form.errors[`sites.${locale}.domain`]}
				>
					{#snippet children(control)}
						<Input
							{...control}
							bind:value={
								() => selected.domain ?? '',
								(next) => form.setSite(locale, { domain: String(next ?? '') })
							}
							readonly={!mayEdit}
							autocomplete="off"
							spellcheck="false"
							placeholder="studio.{locale.slice(0, 2)}"
						/>
					{/snippet}
				</Field>
			{:else}
				<Field
					id="settings-sites.{locale}.prefix"
					label="Prefix"
					hint={isOrigin ? 'Empty: pages start right after the domain.' : undefined}
					error={form.errors[`sites.${locale}.prefix`]}
				>
					{#snippet children(control)}
						<Input
							{...control}
							bind:value={
								() => selected.prefix,
								(next) => form.setSite(locale, { prefix: String(next ?? '') })
							}
							readonly={!mayEdit}
							autocomplete="off"
							spellcheck="false"
						/>
					{/snippet}
				</Field>
			{/if}
			{#if url}
				<p class="font-mono text-xs wrap-anywhere text-muted-foreground">{url}</p>
			{/if}
			{#if !isOrigin}
				<Field id="settings-site-origin" label="Inherit content from">
					{#snippet children(control)}
						<Select
							{...control}
							class="w-full"
							value={origin}
							options={[{ value: origin, label: label(origin) }]}
							disabled
						/>
					{/snippet}
				</Field>
			{/if}
		{/key}
	</Card>
</div>

{#if adding}
	<AddSite
		bind:open={adding}
		taken={sites.map(({ locale }) => locale)}
		deleted={form.view.deleted}
		onadd={(locale) => {
			const gone = form.view.deleted.find((site) => site.locale === locale);
			const { prefix, domain } = gone ?? { prefix: prefixFor(locale), domain: undefined };
			form.addSite({ locale, prefix, ...(domain !== undefined && { domain }) });
		}}
	/>
{/if}
<AlertDialog
	bind:open={erasing}
	destructive
	title="Delete {doomed && siteName(doomed.locale)} permanently?"
	description="All its translations are deleted now. You cannot bring them back in the CMS."
	confirm="Delete permanently"
	onconfirm={() => doomed && void erase(doomed.locale)}
/>
