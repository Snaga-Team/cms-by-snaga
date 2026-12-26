<script lang="ts">
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import {
		consentCategories,
		scriptEnvironments,
		scriptPlaces,
		type CustomScript,
	} from '../../scripts.ts';
	import { showAddress } from '../format.ts';
	import { siteName } from '../access/roles.ts';
	import {
		consentLabels,
		environmentLabels,
		optionsOf,
		placeLabels,
		scopeLabels,
	} from './script-labels.ts';
	import type { SettingsForm } from './settings-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Empty from '../ui/Empty.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Label from '../ui/Label.svelte';
	import MultiSelect from '../ui/MultiSelect.svelte';
	import PagePicker from '../ui/PagePicker.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';
	import Table from '../ui/Table.svelte';
	import Textarea from '../ui/Textarea.svelte';
	import RowButton from '../ui/RowButton.svelte';
	import ConsentNote from './ConsentNote.svelte';
	import ScriptTest from './ScriptTest.svelte';

	let { form }: { form: SettingsForm } = $props();
	const { scripts, sites } = $derived(form.values);
	const { script } = $derived(form);
	const wasEnabled = $derived(
		form.view.values.scripts.find(({ id }) => id === script?.id)?.enabled ?? false,
	);
	const nameOf = ({ name }: CustomScript) => name.trim() || 'New script';
	const errorOf = (name: string) => form.errors[`scripts.${script?.id}.${name}`];
	const hasError = (id: string) =>
		Object.keys(form.errors).some((key) => key.startsWith(`scripts.${id}.`));

	/** With those that are chosen and gone, so that they can be taken out. */
	const withGone = (options: { value: string; label: string }[], chosen: string[]) => [
		...options,
		...chosen
			.filter((value) => !options.some((option) => option.value === value))
			.map((value) => ({ value, label: `${value} · deleted` })),
	];
	const siteOptions = $derived(
		withGone(
			sites.map(({ locale }) => ({ value: locale, label: siteName(locale) })),
			script && script.sites !== 'all' ? script.sites : [],
		),
	);
	const collectionOptions = $derived(
		withGone(
			form.view.collections.map(({ handle, title }) => ({ value: handle, label: title })),
			script?.collections ?? [],
		),
	);

	let asking = $state(false);
	let testing = $state(false);
	let picked = $state('');
	let picks = $state(0);

	let dragged = $state<string>();
	let former: CustomScript[] = [];
	let said = $state('');
	async function focus(id: string) {
		await tick();
		document.getElementById(id)?.focus();
	}
	function onkeydown(event: KeyboardEvent, moved: CustomScript, index: number) {
		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		const to = index + (event.key === 'ArrowUp' ? -1 : 1);
		if (to < 0 || to >= scripts.length) return;
		form.moveScript(moved.id, to);
		said = `${nameOf(moved)} is ${to + 1} of ${scripts.length}`;
		void focus(`script-move-${moved.id}`);
	}
	function add() {
		form.addScript();
		void focus(`settings-scripts.${form.scriptId}.name`);
	}
	function addPage(entry: string) {
		if (script && !script.pages.includes(entry))
			form.setScript({ pages: [...script.pages, entry] });
		// A new field for the next page.
		picked = '';
		picks += 1;
		void focus(`settings-scripts.${script?.id}.pages`);
	}
</script>

{#if !form.view.mayScript}
	<Alert title="Script access restricted">Ask an administrator for Manage custom scripts.</Alert>
{:else}
	<div class="flex flex-wrap items-start gap-6">
		<Card
			as="section"
			class="flex min-w-0 flex-[1.55_1_28rem] flex-col gap-4"
			aria-labelledby="settings-scripts"
		>
			<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<h2 id="settings-scripts" class="font-display text-2xl font-semibold">Load order</h2>
				<Button variant="outline" onclick={add}>
					<Plus aria-hidden="true" />
					New script
				</Button>
			</div>
			{#if form.errors.scripts}<Alert>{form.errors.scripts}</Alert>{/if}
			{#if scripts.length === 0}
				<Empty
					title="No scripts yet"
					text="Add a chat, a booking widget or a pixel. Scripts run only on the site, never in the CMS."
				/>
			{:else}
				<Table label="Load order" plain>
					{#snippet head()}
						<th>Script</th>
						<th>Position</th>
						<th>Status</th>
						<th><span class="sr-only">Move</span></th>
					{/snippet}
					{#each scripts as row, index (row.id)}
						<tr
							class={[
								'relative hover:bg-secondary',
								row.id === script?.id && 'bg-secondary',
								dragged === row.id && 'opacity-50',
							]}
							ondragover={(event) => {
								if (dragged === undefined) return;
								event.preventDefault();
								if (dragged !== row.id) form.moveScript(dragged, index);
							}}
							ondrop={(event) => {
								if (dragged === undefined) return;
								event.preventDefault();
								dragged = undefined;
							}}
						>
							<td class={hasError(row.id) ? 'text-danger-text' : undefined}>
								<RowButton
									aria-pressed={row.id === script?.id}
									onclick={() => (form.scriptId = row.id)}
									class="text-left"
								>
									{nameOf(row)}
									{#if hasError(row.id)}<span class="sr-only">, has mistakes</span>{/if}
								</RowButton>
							</td>
							<td class="text-muted-foreground">{placeLabels[row.place].short}</td>
							<td class={row.enabled ? undefined : 'text-muted-foreground'}>
								{row.enabled ? 'Enabled' : 'Disabled'}
							</td>
							<td class="relative z-1 w-12">
								<!-- Not a button: Firefox does not drag buttons. -->
								<span
									id="script-move-{row.id}"
									role="button"
									tabindex="0"
									draggable="true"
									aria-label="Move {nameOf(row)}"
									title="Drag to move, or use the arrow keys"
									class="flex size-8 cursor-grab items-center justify-center hover:bg-accent"
									ondragstart={(event) => {
										former = scripts;
										dragged = row.id;
										// Firefox drags nothing without data.
										event.dataTransfer?.setData('text/plain', nameOf(row));
									}}
									ondragend={() => {
										// Let go outside of the list.
										if (dragged !== undefined) form.set('scripts', former);
										dragged = undefined;
									}}
									onkeydown={(event) => onkeydown(event, row, index)}
								>
									<GripVertical class="size-4" aria-hidden="true" />
								</span>
							</td>
						</tr>
					{/each}
				</Table>
				<p class="text-muted-foreground">
					Scripts in the head load first, then those at the start and at the end of the body.
				</p>
			{/if}
			<p class="sr-only" role="status">{said}</p>
			{#if script}
				{#key script.id}
					<div class="flex flex-col gap-4 border-t pt-4">
						<Field id="settings-scripts.{script.id}.name" label="Name" error={errorOf('name')}>
							{#snippet children(control)}
								<Input
									{...control}
									bind:value={
										() => script.name, (next) => form.setScript({ name: String(next ?? '') })
									}
									autocomplete="off"
								/>
							{/snippet}
						</Field>
						<Field
							id="settings-scripts.{script.id}.description"
							label="Description"
							error={errorOf('description')}
						>
							{#snippet children(control)}
								<Input
									{...control}
									bind:value={
										() => script.description,
										(next) => form.setScript({ description: String(next ?? '') })
									}
									autocomplete="off"
								/>
							{/snippet}
						</Field>
						<Field
							id="settings-scripts.{script.id}.code"
							label="Code"
							hint="HTML. Put JavaScript inside of <script>. Everyone who visits the site can read it."
							error={errorOf('code')}
						>
							{#snippet children(control)}
								<Textarea
									{...control}
									bind:value={() => script.code, (code) => form.setScript({ code: code ?? '' })}
									class="max-h-120 font-mono text-xs"
									spellcheck="false"
									autocomplete="off"
								/>
							{/snippet}
						</Field>
						<div class="flex flex-wrap justify-between gap-2">
							<Button
								variant="outline"
								disabled={script.code.trim() === ''}
								onclick={() => (asking = true)}
							>
								Open test preview
							</Button>
							<Button variant="ghost" class="text-danger-text" onclick={() => form.removeScript()}>
								Delete script
							</Button>
						</div>
					</div>
				{/key}
			{/if}
		</Card>

		{#if script}
			<Card
				as="section"
				class="flex min-w-0 flex-[1_1_18rem] flex-col gap-4"
				aria-labelledby="settings-script"
			>
				<h2 id="settings-script" class="font-display text-2xl font-semibold wrap-anywhere">
					{nameOf(script)}
				</h2>
				{#key script.id}
					<div class="flex items-center gap-3">
						<Switch
							id="settings-script-enabled"
							bind:checked={() => script.enabled, (enabled) => form.setScript({ enabled })}
						/>
						<Label for="settings-script-enabled">Enabled</Label>
					</div>
					{#if wasEnabled && !script.enabled}
						<Alert variant="success" title="Script disabled">
							Pages stop loading it after you save. The code is still available.
						</Alert>
					{/if}
					<Field id="settings-script-place" label="Location">
						{#snippet children(control)}
							<Select
								{...control}
								class="w-full"
								bind:value={
									() => script.place,
									(next) => form.setScript({ place: scriptPlaces.find((one) => one === next)! })
								}
								options={scriptPlaces.map((value) => ({ value, label: placeLabels[value].long }))}
							/>
						{/snippet}
					</Field>
					<Field id="settings-script-sites" label="Sites">
						{#snippet children(control)}
							<Select
								{...control}
								class="w-full"
								bind:value={
									() => (script.sites === 'all' ? 'all' : 'some'),
									(next) =>
										form.setScript({
											sites: next === 'all' ? 'all' : sites.map(({ locale }) => locale),
										})
								}
								options={[
									{ value: 'all', label: 'All sites' },
									{ value: 'some', label: 'Selected sites' },
								]}
							/>
						{/snippet}
					</Field>
					{#if script.sites !== 'all'}
						{const chosen = $derived(script.sites)}
						<Field
							id="settings-scripts.{script.id}.sites"
							label="Selected sites"
							error={errorOf('sites')}
						>
							{#snippet children({ 'aria-describedby': describedBy, ...control })}
								<MultiSelect
									{...control}
									{...describedBy ? { 'aria-describedby': describedBy } : {}}
									class="w-full"
									bind:value={() => chosen, (next) => form.setScript({ sites: next })}
									options={siteOptions}
								/>
							{/snippet}
						</Field>
					{/if}
					<Field
						id="settings-script-environment"
						label="Environment"
						hint="This copy is {form.view.environment}."
					>
						{#snippet children(control)}
							<Select
								{...control}
								class="w-full"
								bind:value={
									() => script.environment,
									(next) =>
										form.setScript({
											environment: scriptEnvironments.find((one) => one === next)!,
										})
								}
								options={optionsOf(environmentLabels)}
							/>
						{/snippet}
					</Field>
					<Field id="settings-script-on" label="Load on">
						{#snippet children(control)}
							<Select
								{...control}
								class="w-full"
								bind:value={
									() => script.on, (next) => form.setScript({ on: next as CustomScript['on'] })
								}
								options={optionsOf(scopeLabels)}
							/>
						{/snippet}
					</Field>
					{#if script.on === 'collections'}
						<fieldset
							id="settings-scripts.{script.id}.collections"
							tabindex="-1"
							class="flex flex-col gap-3 outline-none"
						>
							<legend class="sr-only">Collections</legend>
							{#each collectionOptions as { value, label } (value)}
								<CheckboxRow
									class="w-fit font-medium"
									checked={script.collections.includes(value)}
									onCheckedChange={(on) =>
										form.setScript({
											collections: on
												? [...script.collections, value]
												: script.collections.filter((one) => one !== value),
										})}
								>
									{label}
								</CheckboxRow>
							{/each}
							{#if errorOf('collections')}
								<p class="text-danger-text">{errorOf('collections')}</p>
							{/if}
						</fieldset>
					{:else if script.on === 'pages'}
						{#key picks}
							<Field
								id="settings-scripts.{script.id}.pages"
								label="Pages"
								hint="In all chosen languages. The choice stays when the address changes."
								error={errorOf('pages')}
							>
								{#snippet children(control)}
									<PagePicker
										{...control}
										bind:value={picked}
										source="settings/pages"
										placeholder="Add a page…"
										onchoose={(page) => {
											form.pages = { ...form.pages, [page.entry!]: page };
											addPage(page.entry!);
										}}
									/>
								{/snippet}
							</Field>
						{/key}
						{#if script.pages.length > 0}
							<ul class="border" aria-label="Selected pages">
								{#each script.pages as entry (entry)}
									{const page = $derived(form.pages[entry])}
									<li class="flex items-center gap-2 border-b py-1 pr-1 pl-3 last:border-b-0">
										<div class="min-w-0 flex-1">
											<p class="truncate font-medium">{page?.title ?? entry}</p>
											<p class="truncate text-xs text-muted-foreground">
												{page ? showAddress(page.address) : 'Not on the site now'}
											</p>
										</div>
										<Button
											variant="ghost"
											size="icon"
											aria-label="Remove {page?.title ?? entry}"
											onclick={() => {
												form.setScript({ pages: script.pages.filter((one) => one !== entry) });
												void focus(`settings-scripts.${script.id}.pages`);
											}}
										>
											<X aria-hidden="true" />
										</Button>
									</li>
								{/each}
							</ul>
						{/if}
					{/if}
					<Field id="settings-script-consent" label="Consent category">
						{#snippet children(control)}
							<Select
								{...control}
								class="w-full"
								bind:value={
									() => script.consent,
									(next) =>
										form.setScript({ consent: consentCategories.find((one) => one === next)! })
								}
								options={optionsOf(consentLabels)}
							/>
						{/snippet}
					</Field>
					{#if script.enabled}
						<ConsentNote category={script.consent} provider={form.view.consent} what="Script" />
					{/if}
				{/key}
			</Card>
			<AlertDialog
				bind:open={asking}
				title="Open isolated preview?"
				description="Only {nameOf(script)} will be tested outside the editor. Consent rules apply."
				confirm="Open preview"
				onconfirm={() => (testing = true)}
			/>
			{#if testing}<ScriptTest bind:open={testing} {script} />{/if}
		{/if}
	</div>
{/if}
