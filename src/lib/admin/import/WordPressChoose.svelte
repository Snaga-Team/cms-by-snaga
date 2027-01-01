<script lang="ts">
	import type { WpCheck } from '../../server/import/wordpress/wordpress-types.ts';
	import { count } from '../format.ts';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Table from '../ui/Table.svelte';
	import NewFields from './NewFields.svelte';
	import { NEW, type Choice, type NewThing, type TypeChoice } from './wordpress-choice.svelte.ts';

	/** Which types of WordPress move, to which collections, and what goes into which field. */
	interface Props {
		choice: Choice;
		check: WpCheck | undefined;
		/** Address of the result, without the tab. */
		link: string;
	}
	let { choice, check, link }: Props = $props();

	const collections = $derived([
		...(choice.mayCreate.collections ? [{ value: NEW, label: 'New collection' }] : []),
		...choice.targets.map(({ handle, title }) => ({ value: handle, label: title })),
	]);
	const entries = (amount: number) => count(amount, 'entry', 'entries');
	const list = new Intl.ListFormat('en');

	const moving = $derived(choice.types.filter((type) => type.moves));
	const isAnyOpen = $derived(moving.some((type) => type.isOpen));

	/** For which sources fields are created now. Undefined: for all that have none. */
	let adding = $state.raw<{ type: TypeChoice; only?: string }>();
	let isAdding = $state(false);
	function add(type: TypeChoice, only?: string) {
		adding = { type, ...(only !== undefined && { only }) };
		isAdding = true;
	}

	function toggle(type: TypeChoice, moves: boolean) {
		type.moves = moves;
		type.isOpen = true;
		// With one collection there is nothing to choose.
		if (moves && !type.collection && collections.length === 1) type.goTo(collections[0]!.value);
	}
</script>

{#snippet naming(id: string, thing: string, made: NewThing, error: string | undefined)}
	<div class="mt-4 flex flex-wrap items-start gap-4">
		<Field id="{id}-title" label="{thing} title" error={made.titleError} class="w-full max-w-80">
			{#snippet children(attributes)}
				<Input {...attributes} bind:value={made.title} maxlength={200} />
			{/snippet}
		</Field>
		<Field id="{id}-handle" label="{thing} handle" {error} class="w-full max-w-80">
			{#snippet children(attributes)}
				<Input
					{...attributes}
					bind:value={() => made.handle, (handle) => made.rename(handle)}
					autocapitalize="off"
					spellcheck={false}
				/>
			{/snippet}
		</Field>
	</div>
{/snippet}

<div class="flex flex-col gap-4">
	{#if check?.state === 'refused'}
		<Alert title="The entries could not be checked"><p>{check.message}</p></Alert>
	{:else if check?.state === 'done'}
		<Alert variant="info" title="These entries were checked">
			<p>You can open the result, or change the choice and check again.</p>
			<p class="mt-2">
				<Button variant="outline" size="sm" href="/admin/import/{check.import}">
					Open the result
				</Button>
			</p>
		</Alert>
	{/if}
	{#if collections.length === 0}
		<Alert variant="warning" title="There is no collection to fill">
			<p>Entries move into collections that you can create entries in. Create one first.</p>
		</Alert>
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
			<p class="text-muted-foreground">
				The title, the address and the redirect from the old address move by themselves.
			</p>
			{#if moving.length > 1}
				<Button
					variant="outline"
					onclick={() => {
						const isOpen = !isAnyOpen;
						for (const type of moving) type.isOpen = isOpen;
					}}
				>
					{isAnyOpen ? 'Collapse all' : 'Expand all'}
				</Button>
			{/if}
		</div>
	{/if}
	{#each choice.types as type (type.name)}
		{const chosen = $derived(choice.countOf(type.name))}
		{const all = $derived(choice.allOf(type.name))}
		<Card as="section" aria-label={type.title}>
			<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<CheckboxRow
					checked={type.moves}
					onCheckedChange={(moves) => toggle(type, moves)}
					disabled={collections.length === 0}
				>
					<span class="text-base font-medium">{type.title}</span>
				</CheckboxRow>
				<div class="flex flex-wrap items-center gap-3">
					{#if type.moves && !type.isOpen}
						{#if choice.needsAttention(type)}
							<Badge>
								<span class="size-1.5 bg-warning" aria-hidden="true"></span>
								Needs attention
							</Badge>
						{/if}
						{#if type.goesTo}
							<Caption>To {type.goesTo} · {count(type.moving, 'field')}</Caption>
						{/if}
					{/if}
					<Caption>{chosen === all ? entries(all) : `${chosen} of ${entries(all)}`}</Caption>
					<Button
						variant="outline"
						size="sm"
						href="{link}/entries?{new URLSearchParams({ type: type.name })}"
						aria-label="Choose entries of {type.title}"
					>
						Choose entries
					</Button>
					{#if type.moves}
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label="Fields of {type.title}"
							aria-expanded={type.isOpen}
							onclick={() => (type.isOpen = !type.isOpen)}
						>
							<ChevronDown class={[type.isOpen && 'rotate-180']} aria-hidden="true" />
						</Button>
					{/if}
				</div>
			</div>
			{#if type.moves && type.isOpen}
				<Field id="target-{type.name}" label="Collection" class="mt-4 max-w-80">
					{#snippet children(attributes)}
						<Select
							{...attributes}
							value={type.collection}
							options={collections}
							placeholder="Choose a collection"
							onchange={(collection) => type.goTo(collection)}
						/>
					{/snippet}
				</Field>
				{#if type.isNew}
					{@render naming(
						`new-${type.name}`,
						'Collection',
						type.created,
						choice.collectionError(type),
					)}
					<div class="mt-4">
						<Alert variant="info" title="A new collection has no pages">
							<p>
								Its entries move, but redirects from old addresses and texts for search engines do
								not. If the site needs pages for them, create the collection with a route first and
								choose it here.
							</p>
						</Alert>
					</div>
				{/if}
				{#if type.collection}
					{#if type.losesText}
						<div class="mt-4">
							<Alert variant="warning" title="The text does not move">
								<p>
									{#if type.isNew}
										Choose a type of field for it.
									{:else}
										{choice.mayCreate.fields
											? 'Choose a field for it or create one.'
											: 'Choose a field for it. If there is none, add a Rich Text or a Visual Editor to the blueprint of the collection.'}
									{/if}
								</p>
							</Alert>
						</div>
					{/if}
					{#if type.missing.length > 0}
						<div class="mt-4">
							<Alert variant="warning" title="A required field gets nothing">
								<p>
									{list.format(type.missing.map(({ label }) => label))}. Choose what goes there, or
									the entries stay out.
								</p>
							</Alert>
						</div>
					{/if}
					{#if type.lacking.length > 0}
						<div class="mt-4">
							<Alert variant="info" title="Some things have no field in {type.goesTo}">
								<p>
									They stay behind as it is now. You can add fields for them to the blueprint of the
									collection right here.
								</p>
								<p class="mt-2">
									<Button variant="outline" onclick={() => add(type)}>Create missing fields</Button>
								</p>
							</Alert>
						</div>
					{:else if type.homeless.length > 0}
						<div class="mt-4">
							<Alert variant="info" title="Some terms have no field">
								<p>
									{list.format(type.homeless.map(({ label }) => label))}. The blueprint of this
									collection stays as it is. To move them, add a Taxonomy field to it and open this
									page again.
								</p>
							</Alert>
						</div>
					{/if}
					<div class="mt-4">
						<Table label="Fields of {type.title}">
							{#snippet head()}
								<th>In WordPress</th>
								<th>Entries</th>
								<th>{type.isNew ? 'New field' : 'In SnagaCMS'}</th>
							{/snippet}
							{#each type.shown as source (source.id)}
								{const options = $derived(type.optionsOf(source))}
								{const mayAdd = $derived(type.lacking.includes(source))}
								<tr>
									<td class="w-1/2 min-w-40 py-2 break-words !whitespace-normal">{source.label}</td>
									<td>{source.entries}</td>
									<td class="py-2">
										{#if options.length > 0}
											<Select
												class="w-60!"
												aria-label="Field for {source.label}"
												value={type.chosenOf(source)}
												options={mayAdd
													? [...options, { value: NEW, label: 'New field…' }]
													: options}
												placeholder="Don’t move"
												emptyLabel="Don’t move"
												onchange={(field) =>
													field === NEW ? add(type, source.id) : type.put(source.id, field)}
											/>
										{:else if mayAdd}
											<Button
												variant="outline"
												aria-label="Create a field for {source.label}"
												onclick={() => add(type, source.id)}
											>
												Create field
											</Button>
										{:else}
											<span class="text-muted-foreground">No field for it</span>
										{/if}
									</td>
								</tr>
							{/each}
							{#snippet footer()}
								<Caption>
									{type.moving} of {count(type.shown.length + type.hidden, 'field')} move
								</Caption>
								{#if type.hidden > 0}
									<Button variant="outline" size="sm" onclick={() => (type.isWhole = true)}>
										Show {type.hidden} more
									</Button>
								{/if}
							{/snippet}
						</Table>
					</div>
					{#each type.newTerms as { id, label } (id)}
						<section class="mt-6" aria-label="New taxonomy for {label}">
							<h3 class="font-medium">New taxonomy for {label}</h3>
							{@render naming(
								`terms-${type.name}-${id}`,
								'Taxonomy',
								choice.taxonomyOf(id),
								choice.taxonomyError(id),
							)}
						</section>
					{/each}
				{/if}
			{/if}
		</Card>
	{/each}
</div>

{#if adding}
	{#key adding}
		<NewFields bind:open={isAdding} {choice} type={adding.type} only={adding.only} />
	{/key}
{/if}
