<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import type { ImportView, PreviewList, PreviewView } from '../../server/import/import-types.ts';
	import { api, apiAs, type ApiResult } from '../api.ts';
	import { count } from '../format.ts';
	import NotFound from '../NotFound.svelte';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import SearchInput from '../ui/SearchInput.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import TableState from '../ui/TableState.svelte';
	import ImportStep from './ImportStep.svelte';
	import { oldPageOf, PREVIEW_TABS, previewLink, tabOf } from './preview-page.ts';

	/** Before the import: the entries it would write, and what becomes of the one that is open. */
	let { id, entry }: { id: string; entry?: string | undefined } = $props();

	/** A longer list slows the page down, and nobody reads it to the end. */
	const SHOWN = 200;

	let result = $state.raw<ApiResult<ImportView>>();
	let list = $state.raw<ApiResult<PreviewList>>();
	let view = $state.raw<ApiResult<PreviewView>>();
	let search = $state('');

	const tab = $derived(tabOf(page.url.searchParams.get('view')));
	const entries = $derived(list?.ok ? list.data.entries : []);
	const found = $derived(
		entries.filter(({ title }) => title.toLowerCase().includes(search.trim().toLowerCase())),
	);
	/** Something is always open: an empty half of the screen tells nothing. */
	const open = $derived(entry ?? entries[0]?.key);
	const place = $derived(entries.findIndex(({ key }) => key === open));
	const previous = $derived(entries[place - 1]);
	const following = $derived(place < 0 ? undefined : entries[place + 1]);

	async function loadList() {
		const [one, all] = await Promise.all([
			api('GET', `import/${id}`),
			apiAs<PreviewList>('GET', `import/${id}/preview`),
		]);
		result = one;
		list = all;
	}
	void loadList();
	async function loadEntry(key: string) {
		const next = await apiAs<PreviewView>(
			'GET',
			`import/${id}/preview?entry=${encodeURIComponent(key)}`,
		);
		// Another entry can be opened meanwhile.
		if (key === open) view = next;
	}
	$effect(() => {
		if (open) void loadEntry(open);
	});

	const back = $derived(`/admin/import/${id}`);
	const source = $derived(result?.ok ? result.data.source : 'wordpress');
	const current = $derived(view?.ok ? view.data : undefined);
	/** Fields that are empty on both sides with no note are left out: most of the blueprint is. */
	const filled = $derived(
		current?.fields.filter(({ from, draft, parts, note }) => from || draft || parts || note) ?? [],
	);
	const empty = $derived((current?.fields.length ?? 0) - filled.length);
	const old = $derived(current && oldPageOf(current));
	const held = { draft: 'Draft in the source', closed: 'Was closed' };
</script>

{#if list?.ok === false && list.status === 404}
	<NotFound thing="Checked file" />
{:else}
	<ImportStep
		{source}
		step="check"
		links={{ check: back }}
		title="Preview entries"
		note="Nothing is written yet. This is how each draft will look after the import."
		back={{ href: back, label: 'Back to the check' }}
		next={entries.length > 1 ? next : undefined}
	>
		{#if list?.ok === false}
			<Card padding={0}>
				<TableState
					title="The preview could not be loaded"
					message={list.message}
					onretry={loadList}
				/>
			</Card>
		{:else if !list}
			<Skeleton class="h-60 w-full" />
		{:else if entries.length === 0}
			<Alert variant="info" title="Nothing to preview">
				<p>No entry of this import would be written.</p>
			</Alert>
		{:else}
			<div class="grid items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
				<Card padding={0} as="section" aria-label="Entries">
					<div class="border-b p-2">
						<SearchInput
							bind:value={search}
							aria-label="Search entries"
							placeholder="Search entries…"
						/>
					</div>
					<ul class="max-h-160 overflow-y-auto">
						{#each found.slice(0, SHOWN) as one (one.key)}
							<li class="not-first:border-t">
								<a
									href={previewLink(id, one.key, tab)}
									aria-current={one.key === open ? 'true' : undefined}
									class="block border-l-2 border-transparent px-3 py-2 -outline-offset-2 hover:bg-secondary aria-[current=true]:border-primary aria-[current=true]:bg-secondary"
								>
									<span class="block truncate font-medium">{one.title || 'Untitled'}</span>
									<Caption>
										{one.collection}{one.held ? ` · ${held[one.held]}` : ''}
									</Caption>
								</a>
							</li>
						{:else}
							<li class="px-3 py-6 text-center text-muted-foreground">Nothing found</li>
						{/each}
					</ul>
					<div class="border-t px-3 py-2">
						<Caption>
							{found.length > SHOWN
								? `First ${SHOWN} of ${count(found.length, 'entry', 'entries')}. Search for the others`
								: count(found.length, 'entry', 'entries')}
						</Caption>
					</div>
				</Card>
				<div class="min-w-0">
					{#if view?.ok === false}
						<Card padding={0}>
							<TableState
								title="The entry could not be loaded"
								message={view.message}
								onretry={() => open && loadEntry(open)}
							/>
						</Card>
					{:else if current}
						<div class="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
							<h2 class="min-w-0 text-xl font-medium break-words">
								{current.title || 'Untitled'}
							</h2>
							{#if current.held}<Badge>{held[current.held]}</Badge>{/if}
							{#if old && 'href' in old}
								<a
									href={old.href}
									target="_blank"
									rel="noreferrer"
									class="ml-auto inline-flex items-center gap-1.5 underline"
								>
									Open the old page
									<ExternalLink class="size-4" aria-hidden="true" />
								</a>
							{:else if old}
								<span class="ml-auto text-muted-foreground">{old.reason}</span>
							{/if}
						</div>
						{#if current.notes.length > 0}
							<div class="mb-4">
								<Alert variant="warning" title="To know about this entry">
									<ul class="flex list-disc flex-col gap-1 pl-4">
										{#each current.notes as note (note)}<li>{note}</li>{/each}
									</ul>
								</Alert>
							</div>
						{/if}
						<Tabs
							label="View of the entry"
							value={tab}
							tabs={PREVIEW_TABS}
							onchange={(value) =>
								void goto(previewLink(id, open!, tabOf(value)), { reset: false, replace: true })}
						>
							{#if tab === 'fields'}
								<Table label="Fields">
									{#snippet head()}
										<th>In the source</th>
										<th>Value there</th>
										<th>Field</th>
										<th>In the draft</th>
										<th>Note</th>
									{/snippet}
									{#each filled as field (field.handle)}
										<tr class="[&_td]:py-2 [&_td]:align-top">
											<td class="min-w-32 break-words !whitespace-normal">
												{#if field.source}
													{field.source}
												{:else}
													<span class="text-muted-foreground">—</span>
												{/if}
											</td>
											<td class="w-1/4 min-w-40 !whitespace-normal wrap-anywhere">
												{field.from || '—'}
											</td>
											<td class="min-w-32">
												{field.label}
												<Caption verbatim>{field.handle}</Caption>
											</td>
											<td class="w-1/4 min-w-40 !whitespace-normal wrap-anywhere">
												{field.draft || (field.parts ? '' : '—')}
												{#if field.parts}<Caption as="p">{field.parts}</Caption>{/if}
											</td>
											<td class="w-1/5 min-w-40 !whitespace-normal text-muted-foreground">
												{field.note ?? '—'}
											</td>
										</tr>
									{/each}
									{#snippet footer()}
										<Caption>
											{count(filled.length, 'field')}{empty > 0
												? ` · ${count(empty, 'empty field')} not shown`
												: ''}
										</Caption>
									{/snippet}
								</Table>
							{:else if 'href' in current.page}
								<iframe
									src={current.page.href}
									title="Page of {current.title}"
									class="h-[70vh] w-full border bg-card"
								></iframe>
							{:else}
								<Alert variant="info" title="This entry has no page">
									<p>{current.page.reason}</p>
								</Alert>
								{#if current.page.html}
									<Card
										class="mt-4 max-w-240 [&_a]:text-primary-text [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:font-semibold [&_img]:max-w-full [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&>*+*]:mt-3"
									>
										<!-- Made by the server from the fields, never the HTML of the source. -->
										{@html current.page.html}
									</Card>
								{/if}
							{/if}
						</Tabs>
					{:else}
						<Skeleton class="h-60 w-full" />
					{/if}
				</div>
			</div>
		{/if}
	</ImportStep>
{/if}

{#snippet next()}
	{#each [{ to: previous, label: 'Previous entry' }, { to: following, label: 'Next entry' }] as { to, label } (label)}
		<Button
			variant="outline"
			size="lg"
			disabled={!to}
			onclick={() => to && void goto(previewLink(id, to.key, tab), { reset: false })}
		>
			{label}
		</Button>
	{/each}
{/snippet}
