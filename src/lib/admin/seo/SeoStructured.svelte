<script lang="ts">
	import { adminPath, PAGES } from '../../admin-path.ts';
	import { siteSchemaNames } from '../../schema-names.ts';
	import type { SeoOwnerList, SeoOwnerRow } from '../../server/seo/seo-defaults-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { schemaHref } from './seo-defaults.svelte.ts';
	import type { SeoForm } from './seo-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Empty from '../ui/Empty.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import Table from '../ui/Table.svelte';
	import TableState from '../ui/TableState.svelte';
	import SchemaFields from './SchemaFields.svelte';
	import SeoHeader from './SeoHeader.svelte';
	import SeoPreview from './SeoPreview.svelte';

	/** What search engines read about the site itself, and the way to schemas of collections. */
	let { form }: { form: SeoForm } = $props();
	const hints = {
		organization: 'Who runs the site. It is on the home page.',
		website: 'How the site is called. It is on the home page.',
	};

	let owners = $state.raw<ApiResult<SeoOwnerList>>();
	async function load() {
		owners = await api('GET', 'seo/owners');
	}
	void load();
	const rows = $derived(
		owners?.ok ? owners.data.rows.filter(({ kind }) => kind === 'collections') : [],
	);
	const statusOf = ({ route, schemaType, schemaProblems, handle }: SeoOwnerRow) =>
		!route
			? 'No route'
			: schemaProblems.length > 0
				? 'Incomplete'
				: schemaType
					? 'Configured'
					: handle === PAGES
						? 'Automatic'
						: 'Not used';
</script>

<SeoHeader {form} current="structured-data" />
<div class="flex flex-wrap items-start gap-6">
	<div class="flex min-w-0 flex-[3_1_30rem] flex-col gap-4">
		{#each siteSchemaNames as name (name)}
			{const schema = $derived(form.view.schemas[name])}
			<Card as="section" class="flex flex-col gap-5" aria-labelledby="seo-{name}">
				<div>
					<h2 id="seo-{name}" class="font-display text-2xl font-semibold">{schema.type}</h2>
					<p class="mt-1 text-muted-foreground">
						{hints[name]}
						{#if Object.keys(form.maps[name]).length === 0}Connect a name to add it.{/if}
					</p>
				</div>
				<SchemaFields
					area={name}
					{schema}
					map={form.maps[name]}
					sources={form.view.sources}
					errors={form.errors}
					readonly={!form.mayMap}
					onset={(property, source) => form.setSource(name, property, source)}
				/>
			</Card>
		{/each}
	</div>
	<div class="flex min-w-0 flex-[2_1_22rem] flex-col gap-4">
		<Card as="section" class="flex flex-col gap-4" aria-labelledby="seo-schemas">
			<h2 id="seo-schemas" class="font-display text-2xl font-semibold">Collection schemas</h2>
			<Table
				label="Collection schemas"
				plain
				busy={!owners}
				state={owners && rows.length === 0 ? state : undefined}
			>
				{#snippet head()}
					<th>Collection</th>
					<th>Schema</th>
					<th>Status</th>
					<th><span class="sr-only">Actions</span></th>
				{/snippet}
				{#if !owners}
					<tr>
						{#each { length: 4 } as _, cell (cell)}<td><Skeleton class="w-16" /></td>{/each}
					</tr>
				{/if}
				{#each rows as row (row.handle)}
					<tr>
						<td class="font-medium">{row.title}</td>
						<td>{row.schemaType ?? (row.handle === PAGES ? 'BreadcrumbList' : 'None')}</td>
						<td>{statusOf(row)}</td>
						<td class="text-right">
							{#if row.route}
								<Button
									variant="outline"
									size="sm"
									href={schemaHref(row, '/admin/seo/structured-data')}
									aria-label="Open the schema of {row.title}"
								>
									Open
								</Button>
							{:else if row.mayRoute}
								<Button
									variant="outline"
									size="sm"
									href="/admin/{adminPath(row.handle)}?view=settings"
									aria-label="Set route of {row.title}"
								>
									Set route
								</Button>
							{/if}
						</td>
					</tr>
				{/each}
			</Table>
			<p class="text-muted-foreground">
				BreadcrumbList is added by itself to every page that has a published page above it.
			</p>
		</Card>
		<SeoPreview {form} locale={form.locale} isCode />
	</div>
</div>

{#snippet state()}
	{#if owners && !owners.ok}
		<TableState title="Unable to load collections" message={owners.message} onretry={load} />
	{:else}
		<Empty title="No collections" text="Collections that your role opens appear here." />
	{/if}
{/snippet}
