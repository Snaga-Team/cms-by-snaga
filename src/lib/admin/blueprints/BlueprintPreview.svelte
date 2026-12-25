<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { PAGES } from '../../admin-path.ts';
	import { plainTabs, SIDEBAR } from '../../field-types.ts';
	import type { BlueprintDraft } from '../../blueprint-draft.ts';
	import type { BlueprintCheck, BlueprintView } from '../../server/blueprints/blueprint-types.ts';
	import type { EntryList, EntryVersions } from '../../server/content/content-types.ts';
	import type { Move } from '../../server/blueprints/schema-changes.ts';
	import { api, type ApiResult } from '../api.ts';
	import { DraftForm, localeName, type DraftView } from '../content/draft-form.svelte.ts';
	import type { Values } from '../../merge.ts';
	import { sampleValues } from './sample-values.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import DraftFields from '../content/DraftFields.svelte';
	import DraftSidebar from '../content/DraftSidebar.svelte';
	import { initially } from '../initially.ts';

	/** The form of the blueprint as it is in the builder. Nothing typed here is ever saved. */
	interface Props {
		view: BlueprintView;
		draft: BlueprintDraft;
		moves: Move[];
		onclose: () => void;
	}
	let { view, draft, moves, onclose }: Props = $props();
	const { area, owner } = initially(() => view);
	const isCollection = area === 'collections';

	type Source = 'empty' | 'sample' | 'existing';
	let source = $state<Source>('empty');
	const [originLocale] = initially(() => view.locales);
	let locale = $state(originLocale!);
	let entry = $state('');
	let entries = $state.raw<EntryList['rows']>();
	let failure = $state.raw<{ message: string }>();
	let errors = $state.raw<BlueprintCheck['errors']>([]);
	let form = $state.raw<DraftForm>();
	/** Set by the last check, until something is typed. */
	let passed = $state(false);
	let checking = $state(false);
	let request = 0;

	const check = (values?: Values): Promise<ApiResult<BlueprintCheck>> =>
		api('POST', `blueprints/${area}/${owner}/check`, {
			draft,
			moves,
			locale,
			...(values && { values }),
		});
	const nothing: EntryVersions = {
		// There is nothing to create here.
		state: 'draft',
		live: undefined,
		draft: undefined,
		seen: {} as EntryVersions['seen'],
		liveAddress: undefined,
		files: [],
		terms: [],
		entries: [],
		people: [],
		origin: undefined,
		outdated: {},
		copied: [],
	};

	async function load() {
		const mine = ++request;
		form = undefined;
		failure = undefined;
		passed = false;
		const isOld = () => mine !== request;
		const result = await check();
		if (isOld()) return;
		if (!result.ok) return void (failure = result);
		errors = result.data.errors;
		const { fields, tabs } = result.data;
		if (!fields) return;
		let versions = nothing;
		if (source === 'sample') versions = { ...nothing, draft: sampleValues(result.data) };
		if (source === 'empty') versions = { ...nothing, draft: result.data.defaults };
		if (source === 'existing') {
			if (isCollection && !entries) {
				const list = await api('GET', `collections/${owner}/entries`);
				if (isOld()) return;
				if (!list.ok) return void (failure = list);
				entries = list.data.rows;
			}
			if (isCollection && !entry) return;
			const query = new URLSearchParams({ locale });
			const path = isCollection
				? (`collections/${owner}/entries/${entry}` as const)
				: (`globals/${owner}` as const);
			const found = await api('GET', `${path}?${query}`);
			if (isOld()) return;
			if (!found.ok) return void (failure = found);
			versions = found.data;
		}
		const next: DraftView = {
			...result.data,
			...versions,
			fields,
			tabs: tabs ?? plainTabs(isCollection),
			locale,
			originLocale: originLocale!,
			may: { edit: true },
		};
		form = new DraftForm(next, '');
	}
	$effect(() => {
		void [source, locale, entry];
		untrack(() => void load());
	});
	$effect(() => {
		// Typing makes the last answer old.
		if (form) void $state.snapshot(form.values);
		untrack(() => (passed = false));
	});

	async function validate() {
		if (!form || checking) return;
		checking = true;
		const current = form;
		const result = await check($state.snapshot(current.shown));
		checking = false;
		if (!result.ok) return void toast.error('Unable to check', { description: result.message });
		if (current !== form) return;
		current.errors = result.data.valueErrors;
		passed = current.errors.length === 0;
		void current.focusField(current.errors[0]?.handle);
	}
	const rest = $derived({
		originLocale: originLocale!,
		seesLibrary: view.seesLibrary,
		// It would be a real term.
		mayCreateTerms: false,
	});
	const hasExisting = isCollection || area === 'globals';
	const sources = [
		{ value: 'empty', label: 'Empty' },
		{ value: 'sample', label: 'Sample data' },
		...(hasExisting
			? [
					{
						value: 'existing',
						label: isCollection
							? `Existing ${owner === PAGES ? 'page' : 'entry'}`
							: 'Current values',
					},
				]
			: []),
	];
	const hasSide = $derived(isCollection && form?.openTabs.some(({ handle }) => handle === SIDEBAR));
	const localeOptions = $derived(
		view.locales.map((value) => ({
			value,
			label: `${localeName(value)}${value === originLocale ? ' · Origin' : ''}`,
		})),
	);
</script>

<PageHeader
	title="Preview {draft.title.toLowerCase()}"
	context="Back to builder"
	onback={onclose}
	note="Temporary values · Changes here never affect the {isCollection ? 'entry' : 'site'}"
>
	{#if view.locales.length > 1}
		<Select class="w-44" aria-label="Locale" bind:value={locale} options={localeOptions} />
	{/if}
	<Button onclick={validate} disabled={!form || checking}>Check validation</Button>
</PageHeader>

<Tabs label="Values" value={source} tabs={sources} onchange={(value) => (source = value as Source)}>
	{#if source === 'existing' && isCollection && entries}
		<div class="mb-6 max-w-100">
			<Field
				id="preview-entry"
				label={owner === PAGES ? 'Page' : 'Entry'}
				hint={entries.length === 0 ? 'There is nothing to show yet.' : undefined}
			>
				{#snippet children(control)}
					<Select
						{...control}
						bind:value={entry}
						placeholder="Choose…"
						options={entries!.map(({ key, title }) => ({ value: key, label: title }))}
					/>
				{/snippet}
			</Field>
		</div>
	{/if}
	<div role="status">
		{#if passed}
			<div class="mb-6"><Alert variant="info">These values can be published.</Alert></div>
		{/if}
	</div>
	{#if failure}
		<TableState title="Unable to show the form" message={failure.message} onretry={load} />
	{:else if errors.length > 0}
		<Alert title="The form cannot be shown yet">
			<ul class="list-disc pl-4">
				{#each errors as { handle, message }, index (index)}
					<li><span class="font-mono text-xs">{handle}</span>: {message}</li>
				{/each}
			</ul>
		</Alert>
	{:else if form}
		{#key form}
			<div class="flex flex-wrap items-start gap-4">
				<Card as="section" padding={4} class="min-w-0 flex-[1_1_36rem]" aria-label="Form">
					{#if form.fields.length === 0}
						<p class="text-muted-foreground">There are no fields yet.</p>
					{/if}
					<DraftFields {form} thing="preview" hasSidebar={isCollection} {...rest} />
				</Card>
				{#if hasSide}
					<aside class="w-80 max-sm:w-full"><DraftSidebar {form} {...rest} /></aside>
				{/if}
			</div>
		{/key}
	{:else if source !== 'existing' || !isCollection || !entries || entry}
		<Skeleton class="h-80 w-full" />
	{/if}
</Tabs>
