<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Download from '@lucide/svelte/icons/download';
	import type { ImportList, ImportTemplate } from '../../server/import/import-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { explain, sendFile } from '../assets/uploads.svelte.ts';
	import { localeName } from '../content/draft-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';
	import TableState from '../ui/TableState.svelte';
	import NotFound from '../NotFound.svelte';
	import ImportDrop from './ImportDrop.svelte';
	import { tableLink } from './import-steps.ts';
	import ImportStep from './ImportStep.svelte';

	/** The two steps before the check of a table: to prepare it, and to send it. */
	let { step }: { step: 'template' | 'upload' } = $props();

	let result = $state.raw<ApiResult<ImportList>>();
	const list = $derived(result?.ok ? result.data : undefined);
	/** The collections in which the person can create entries. */
	const targets = $derived(list?.mayManage ? list.targets : []);
	let template = $state.raw<ApiResult<ImportTemplate>>();
	/** Name of the file on its way. */
	let checking = $state('');
	let refused = $state<{ file: string; message: string }>();

	/** The address of the page holds the choice, so it survives a refresh and the next steps. */
	const handle = $derived(page.url.searchParams.get('collection') ?? '');
	const chosenLocale = $derived(page.url.searchParams.get('locale') ?? '');
	const choose = (collection: string, language = '') =>
		goto(tableLink('template', collection, language), { reset: false, replace: true });
	const target = $derived(targets.find((one) => one.handle === handle) ?? targets[0]);
	const locale = $derived(
		target?.locales.includes(chosenLocale) ? chosenLocale : (target?.locales[0] ?? ''),
	);
	const query = $derived(
		target && new URLSearchParams({ collection: target.handle, locale }).toString(),
	);
	const missing = $derived(
		template?.ok ? template.data.leftOut.filter(({ required }) => required) : [],
	);
	const others = $derived(
		template?.ok ? template.data.leftOut.filter(({ required }) => !required) : [],
	);

	async function load() {
		result = await api('GET', 'import');
	}
	void load();
	async function loadTemplate(asked: string) {
		const next = await api('GET', `import/csv?${asked}`);
		// Another collection can be chosen meanwhile.
		if (asked === query) template = next;
	}
	$effect(() => {
		template = undefined;
		refused = undefined;
		if (query && step === 'template') void loadTemplate(query);
	});

	async function check(file: File) {
		refused = undefined;
		checking = file.name;
		const name = encodeURIComponent(file.name);
		const nothing = () => {};
		const path = `import/csv?${query}&name=${name}`;
		const answer = await sendFile('POST', path, file, nothing, nothing).answer;
		checking = '';
		if (answer.status === 201) await goto(`/admin/import/${answer.body!.id}`);
		else refused = { file: file.name, message: explain(answer) };
	}
</script>

{#if result?.ok === false && result.status === 404}
	<NotFound thing="Page" />
{:else}
	<ImportStep
		source="csv"
		{step}
		links={{
			template: tableLink('template', target?.handle, locale),
			upload: target && tableLink('upload', target.handle, locale),
		}}
		title={step === 'template' ? 'Prepare the table' : 'Upload the table'}
		note={step === 'template'
			? 'One file fills one collection in one language. One row becomes one entry.'
			: target && `The rows go into ${target.title} · ${localeName(locale)}`}
		back={step === 'upload'
			? { href: tableLink('template', target?.handle, locale), label: 'Back' }
			: undefined}
		next={step === 'template' && target ? next : undefined}
	>
		{#if result?.ok === false}
			<Card padding={0}>
				<TableState title="The page could not be loaded" message={result.message} onretry={load} />
			</Card>
		{:else if !list}
			<Skeleton class="h-60 w-full" />
		{:else if !target}
			<Alert variant="info" title="There is nothing to import into">
				<p>There is no collection in which your role can create entries.</p>
			</Alert>
		{:else if step === 'template'}
			{@render preparing()}
		{:else}
			<div class="flex max-w-180 flex-col gap-4">
				{#if refused}
					<Alert title="{refused.file} was not accepted"><p>{refused.message}</p></Alert>
				{/if}
				<ImportDrop
					label="File to check"
					busy={checking && `Checking ${checking}…`}
					title="Drop the file here"
					released="Release to check"
					hint="CSV · up to 10 MB and 10,000 rows"
					button="Choose a file to check"
					accept=".csv,.tsv,.txt,text/csv"
					onfiles={([file]) => void check(file!)}
				/>
				<p class="text-muted-foreground">
					The check writes nothing to the site and shows all mistakes at once. The file is deleted
					after seven days.
				</p>
			</div>
		{/if}
	</ImportStep>
{/if}

{#snippet next()}
	<Button size="lg" href={tableLink('upload', target?.handle, locale)}>The table is ready</Button>
{/snippet}

{#snippet preparing()}
	{#if target}
		<div class="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
			<Card as="section">
				<h2 class="text-base font-medium">Where the entries go</h2>
				<div class="mt-4 flex flex-col gap-4">
					<Field id="import-collection" label="Collection">
						{#snippet children(attributes)}
							<Select
								{...attributes}
								value={target.handle}
								options={targets.map((one) => ({ value: one.handle, label: one.title }))}
								onchange={(value) => void choose(value)}
							/>
						{/snippet}
					</Field>
					{#if target.locales.length > 1}
						<Field id="import-locale" label="Language">
							{#snippet children(attributes)}
								<Select
									{...attributes}
									value={locale}
									options={target.locales.map((one) => ({ value: one, label: localeName(one) }))}
									onchange={(value) => void choose(target.handle, value)}
								/>
							{/snippet}
						</Field>
					{/if}
				</div>
				<div class="mt-6 border-t pt-4">
					<p class="mb-3 text-muted-foreground">
						Copy your content into the template and keep its first row as it is. A column that you
						do not need can be removed, if it is not required.
					</p>
					<Button variant="outline" href="/admin/api/import/csv/template?{query}" download>
						<Download aria-hidden="true" />
						Download template
					</Button>
				</div>
			</Card>
			<section aria-labelledby="import-columns" class="min-w-0">
				<h2 id="import-columns" class="mb-3 text-base font-medium">Columns of the template</h2>
				{#if missing.length > 0}
					<div class="mb-4">
						<Alert variant="warning" title="Some required fields have no column">
							<p>The drafts are created with these fields empty. Fill them in before publishing.</p>
							<ul class="mt-1">
								{#each missing as { label, reason } (label)}<li>{label}: {reason}</li>{/each}
							</ul>
						</Alert>
					</div>
				{/if}
				{#if template?.ok === false}
					<TableState
						title="The columns could not be loaded"
						message={template.message}
						onretry={() => void loadTemplate(query!)}
					/>
				{:else}
					<Table label="Columns of the template" busy={!template}>
						{#snippet head()}
							<th>Column</th>
							<th>Field</th>
							<th>How to write</th>
						{/snippet}
						{#each template?.data.columns ?? [] as column (column.name)}
							<tr>
								<td class="align-top">
									<div class="flex min-h-12 items-center gap-2">
										<Caption as="span" verbatim tone="inherit">{column.name}</Caption>
										{#if column.required}
											<span class="bg-secondary px-1.5 text-xs text-muted-foreground">
												Required
											</span>
										{/if}
									</div>
								</td>
								<td>{column.label}</td>
								<td class="min-w-60 py-2 !whitespace-normal">
									{column.format}
									{#if column.values.length > 0}
										<Caption verbatim class="break-words">
											{column.values.join(', ')}{column.more ? ` and ${column.more} more` : ''}
										</Caption>
									{/if}
								</td>
							</tr>
						{:else}
							<tr><td colspan="3"><Skeleton class="w-60" /></td></tr>
						{/each}
					</Table>
				{/if}
				{#if others.length > 0}
					<p class="mt-3 text-muted-foreground">
						Without a column: {others.map(({ label }) => label).join(', ')}. Fill them in after the
						import.
					</p>
				{/if}
			</section>
		</div>
	{/if}
{/snippet}
