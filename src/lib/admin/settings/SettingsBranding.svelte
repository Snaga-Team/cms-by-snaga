<script lang="ts">
	import { accentPattern, accentProblem, accentVariables, SNAGA_ACCENT } from '../../accent.ts';
	import { ANY_CONTAINER, assetTypes, isImage, type AssetType } from '../../asset-types.ts';
	import type { SettingsForm } from './settings-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Logo from '../ui/Logo.svelte';
	import Select from '../ui/Select.svelte';
	import AssetsField from '../assets/AssetsField.svelte';

	let { form }: { form: SettingsForm } = $props();
	const { mayEdit, seesLibrary } = $derived(form.view);
	const { logo, accent } = $derived(form.values);

	const logoField = {
		type: 'assets',
		handle: 'logo',
		label: 'Logo',
		required: false,
		localizable: false,
		container: ANY_CONTAINER,
		folder: '',
		max: 1,
		types: (Object.keys(assetTypes) as AssetType[]).filter(isImage),
	} as const;

	/** What people see at once. A color that is only half typed is not a mistake yet. */
	const problem = $derived(
		accent !== null && accentPattern.test(accent) ? accentProblem(accent) : undefined,
	);
	const colors = $derived(
		accentVariables(accent !== null && accentPattern.test(accent) ? accent : SNAGA_ACCENT),
	);
	const picture = $derived.by(() => {
		// The saved one has a public address: the library is not open to everyone.
		if (!('logo' in form.changes)) return undefined;
		const file = logo[0] && form.files[logo[0].asset];
		return file ? `/admin/api/assets/previews/${file.look}/web` : null;
	});
</script>

<div class="flex flex-col gap-4">
	<Card as="section" class="flex flex-col gap-4" aria-labelledby="settings-admin">
		<div>
			<h2 id="settings-admin" class="font-display text-2xl font-semibold">Admin branding</h2>
			<p class="mt-1 text-muted-foreground">
				Choose the logo and accent for the CMS. The public website uses its own branding.
			</p>
		</div>
		<div class="grid gap-3 border-b pb-5 lg:grid-cols-2">
			<Field
				id="settings-logo"
				label="Logo"
				hint="Also on the sign-in page, so anyone can see this file. Without one it is the logo of Snaga."
				error={form.errors.logo}
			>
				{#snippet children(control)}
					<AssetsField
						field={logoField}
						{control}
						bind:value={
							() => logo,
							(next) =>
								form.set(
									'logo',
									((next ?? []) as { asset: string }[]).map(({ asset }) => ({ asset })),
								)
						}
						saved={form.view.values.logo}
						files={form.files}
						locale={form.origin}
						originLocale={form.origin}
						{seesLibrary}
						readonly={!mayEdit}
						hasAlt={false}
						onfiles={form.learnFiles}
					/>
				{/snippet}
			</Field>
			<div class="flex flex-col gap-3">
				<Field id="settings-accent-kind" label="Accent">
					{#snippet children(control)}
						<Select
							{...control}
							class="w-full"
							options={[
								{ value: 'snaga', label: 'Snaga orange' },
								{ value: 'custom', label: 'Custom color' },
							]}
							bind:value={
								() => (accent === null ? 'snaga' : 'custom'),
								(next) => form.set('accent', next === 'snaga' ? null : (accent ?? SNAGA_ACCENT))
							}
							disabled={!mayEdit}
						/>
					{/snippet}
				</Field>
				{#if accent !== null}
					<Field
						id="settings-accent"
						label="Color"
						hint="Buttons, links and marks. It has to be dark enough for white text."
						error={problem ?? form.errors.accent}
					>
						{#snippet children(control)}
							<div class="flex">
								<input
									type="color"
									aria-label="Color, picker"
									value={accentPattern.test(accent) ? accent : SNAGA_ACCENT}
									disabled={!mayEdit}
									oninput={(event) => form.set('accent', event.currentTarget.value)}
									class="h-8 w-12 shrink-0 cursor-pointer border border-r-0 border-input bg-background p-1 disabled:cursor-default"
								/>
								<Input
									{...control}
									class="font-mono"
									bind:value={() => accent, (next) => form.set('accent', String(next ?? '').trim())}
									placeholder={SNAGA_ACCENT}
									readonly={!mayEdit}
									autocomplete="off"
									spellcheck={false}
								/>
							</div>
						{/snippet}
					</Field>
				{/if}
			</div>
		</div>
		{#if mayEdit}
			<Button
				variant="outline"
				class="self-start"
				disabled={logo.length === 0 && accent === null}
				onclick={() => {
					form.set('logo', []);
					form.set('accent', null);
				}}
			>
				Reset branding
			</Button>
		{/if}
	</Card>
	<Card as="section" aria-labelledby="settings-preview">
		<h2 id="settings-preview" class="font-display text-2xl font-semibold">Preview</h2>
		<!-- Only a picture of the header: nothing here can be pressed. -->
		<div
			inert
			class="mt-4 flex flex-wrap items-center gap-3 bg-secondary p-3"
			style={Object.entries(colors)
				.map(([name, value]) => `${name}: ${value}`)
				.join('; ')}
		>
			<div class="mr-auto"><Logo src={picture} /></div>
			<span class="border-b-2 border-primary px-1.5 font-medium text-primary-text">General</span>
			<Button variant="outline">Cancel</Button>
			<Button>Save changes</Button>
		</div>
	</Card>
</div>
