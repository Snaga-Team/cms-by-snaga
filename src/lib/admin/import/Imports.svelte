<script lang="ts">
	import { page } from '$app/state';
	import type { ImportList } from '../../server/import/import-types.ts';
	import type { WpImportList } from '../../server/import/wordpress/wordpress-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import NotFound from '../NotFound.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import TabLinks from '../ui/TabLinks.svelte';
	import { copyPrompt, importPrompt } from './agent-text.ts';
	import ImportFiles from './ImportFiles.svelte';
	import WordPressFiles from './WordPressFiles.svelte';

	/** The start of the section: a new import, or one that was begun before. */
	let result = $state.raw<ApiResult<ImportList>>();
	let uploaded = $state.raw<ApiResult<WpImportList>>();
	const list = $derived(result?.ok ? result.data : undefined);
	const exports = $derived(uploaded?.ok ? uploaded.data.rows.length : 0);
	/** One list at a time. A list with nothing in it has no tab. */
	const tabs = $derived([
		...(exports > 0 || uploaded?.ok === false
			? [{ value: 'exports', label: 'Uploaded exports', href: '/admin/import?list=exports' }]
			: []),
		...(result?.ok === false || (list && (list.rows.length > 0 || !list.mayManage))
			? [{ value: 'imports', label: 'Checks and imports', href: '/admin/import?list=imports' }]
			: []),
	]);
	const wanted = $derived(page.url.searchParams.get('list'));
	const current = $derived((tabs.find(({ value }) => value === wanted) ?? tabs[0])?.value);
	/** Both lists are known, so the tabs do not jump. */
	const isLoaded = $derived(result && (!list?.mayManage || uploaded));

	async function load() {
		result = await api('GET', 'import');
		if (result.ok && result.data.mayManage) await loadExports();
	}
	async function loadExports() {
		uploaded = await api('GET', 'import/wordpress');
	}
	void load();
</script>

{#snippet source(
	title: string,
	text: string,
	points: string[],
	action: { label: string; href: string },
)}
	<Card as="section" aria-label={title} class="flex min-w-0 flex-[1_1_16rem] flex-col">
		<h2 class="text-lg font-medium">{title}</h2>
		<p class="mt-1 text-muted-foreground">{text}</p>
		<ul class="mt-4 mb-6 flex list-disc flex-col gap-1 pl-5">
			{#each points as point (point)}<li>{point}</li>{/each}
		</ul>
		<div class="mt-auto">
			<Button variant="outline" size="lg" href={action.href}>{action.label}</Button>
		</div>
	</Card>
{/snippet}

{#if result?.ok === false && result.status === 404}
	<NotFound thing="Page" />
{:else}
	<PageHeader
		title="Import"
		context="Tools"
		note="Bring content from another site. It arrives as drafts, so the live site stays the same."
	/>
	<div class="mb-4">
		<Alert variant="info" title="Moving a site takes time">
			<p>
				Import brings the content, not the look of the site. Afterwards the entries need a check and
				the design needs setting up: by hand, or with an AI agent such as Claude Code or Codex,
				which we recommend. A small site is often quicker to move by hand. You can also bring only a
				part, such as the blog.
			</p>
		</Alert>
	</div>
	<!-- The cards wait for the rights, so that none of them moves. -->
	{#if result}
		<div class="flex flex-wrap gap-4">
			{#if list?.mayManage}
				<!-- The way we recommend: the only filled card, and the widest. -->
				<section
					aria-label="AI agent"
					class="flex min-w-0 flex-[1.6_1_24rem] flex-col bg-brand-secondary p-6 text-brand-secondary-foreground"
				>
					<p class="font-mono text-xs uppercase">Recommended</p>
					<h2 class="mt-2 font-display text-2xl font-semibold">AI agent</h2>
					<p class="mt-1">
						Let an agent such as Claude Code or Codex do the import in the project of the site.
					</p>
					<ul class="mt-4 mb-6 flex list-disc flex-col gap-1 pl-5">
						<li>Any source: an export, a table or a site</li>
						<li>Only the content, or the whole site with its design</li>
						<li>The agent asks, shows a plan and writes drafts</li>
						<li>It reads what you give it, personal data too</li>
					</ul>
					<div class="mt-auto">
						<Button
							variant="outline"
							size="lg"
							class="text-foreground"
							onclick={() => copyPrompt(importPrompt)}
						>
							Copy AI prompt
						</Button>
					</div>
				</section>
			{/if}
			{@render source(
				'WordPress',
				'Move an old site from its export file.',
				[
					'Posts, pages, custom types, menus, categories and tags',
					'Pictures are taken from the old site',
					'Redirects from the old addresses',
				],
				{ label: 'Import from WordPress', href: '/admin/import/wordpress' },
			)}
			{#if list?.mayManage}
				{@render source(
					'CSV file',
					'Fill one collection from a table, such as Excel or Google Sheets.',
					[
						'A template with the columns of your collection',
						'One row becomes one entry',
						'All mistakes are shown at once, before anything is written',
					],
					{ label: 'Import from a CSV file', href: '/admin/import/csv' },
				)}
			{/if}
		</div>
	{/if}
	{#if isLoaded && current}
		<div class="mt-10">
			<TabLinks label="Lists" {tabs} {current} row />
			{#if current === 'exports'}
				<p class="mb-4 text-muted-foreground">
					Open one to go on, or to move another part of the same site.
				</p>
				<WordPressFiles result={uploaded} onretry={loadExports} />
			{:else}
				<p class="mb-4 text-muted-foreground">
					A check stays here for a week, an import with its report for a month. An import can be
					undone during that month.
				</p>
				<ImportFiles {result} onretry={load} />
			{/if}
		</div>
	{/if}
{/if}
