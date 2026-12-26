<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import FileText from '@lucide/svelte/icons/file-text';
	import Languages from '@lucide/svelte/icons/languages';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Settings from '@lucide/svelte/icons/settings';
	import Trash from '@lucide/svelte/icons/trash';
	import type { Component } from 'svelte';
	import type { BlueprintCheck } from '../../server/blueprints/blueprint-types.ts';
	import type { ChangeKind, SchemaChange } from '../../server/blueprints/schema-changes-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { usesOf } from './blueprint-place.ts';
	import type { Builder } from './builder.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';
	import ChangeRow from './ChangeRow.svelte';
	import { initially } from '../initially.ts';

	/** What a save does to saved content. The parent makes a new one for every opening. */
	let { open = $bindable(), builder }: { open: boolean; builder: Builder } = $props();
	const isAgain = initially(() => builder.reviewing === 'again');
	let result = $state.raw<ApiResult<BlueprintCheck>>();
	async function load() {
		result = undefined;
		const { draft, moves } = builder;
		result = await api('POST', `${builder.path}/check`, { draft, moves });
	}
	void load();
	const check = $derived(result?.ok ? result.data : undefined);
	const changes = $derived(check?.changes ?? []);
	const consumers = $derived(check?.consumers ?? []);
	/** Mistakes in the fieldset itself, not in what uses it. */
	const own = $derived.by(() => {
		const found = consumers.flatMap(({ title, errors }) => errors.map((one) => `${title}: ${one}`));
		return check?.errors.filter(({ message }) => !found.includes(message)) ?? [];
	});

	const icons: Record<ChangeKind, Component> = {
		added: Plus,
		edited: Pencil,
		removed: Trash,
		renamed: ArrowRight,
		handle: ArrowRight,
		restored: RotateCcw,
		type: FileText,
		required: CircleAlert,
		localizable: Languages,
		setting: Settings,
	};
	const nameOf = ({ kind, label, from, to }: SchemaChange) => {
		if (kind === 'renamed' || kind === 'handle' || kind === 'type') {
			return `${label} · ${from} → ${to}`;
		}
		if (kind === 'required') return `${label} · Required`;
		if (kind === 'localizable') return `${label} · One value for all locales`;
		return kind === 'setting' ? `${label} · ${to}` : label;
	};
	function resultOf({ kind, uses, blocked }: SchemaChange): string {
		if (blocked > 0) return `${blocked} of ${uses} do not fit`;
		if (uses === 0) {
			if (kind === 'added') return 'Added';
			return kind === 'removed' ? 'Removed' : 'Changed';
		}
		switch (kind) {
			case 'removed':
				return `Removed, ${uses} kept`;
			case 'renamed':
				return `${uses} moved`;
			case 'handle':
				return `${uses} stay unused`;
			case 'restored':
				return `${uses} shown again`;
			case 'type':
				return `${uses} converted`;
			case 'required':
				return `${uses} missing`;
			case 'localizable':
				return `${uses} translated`;
			default:
				return kind === 'added' ? 'Added' : 'Changed';
		}
	}
	const has = (...kinds: ChangeKind[]) =>
		changes.some(({ kind, uses }) => kinds.includes(kind) && uses > 0);
	const isOk = $derived(check !== undefined && check.errors.length === 0);
</script>

<Dialog
	bind:open
	title={builder.isFieldset ? 'Review fieldset changes' : 'Review changes'}
	description="{builder.title} · {builder.isFieldset
		? count(consumers.length || builder.view.uses, 'blueprint')
		: builder.amount(builder.view.uses)}"
>
	{#if !result}
		<Skeleton class="h-32 w-full" />
	{:else if !check}
		<TableState
			title="Unable to check the changes"
			message={result.ok ? '' : result.message}
			onretry={load}
		/>
	{:else}
		<div class="flex flex-col gap-4">
			{#if isAgain}
				<Alert variant="warning">Saved content changed meanwhile. Look at the changes again.</Alert>
			{/if}
			{#if !isOk}
				<Alert title="Nothing can be saved yet">
					{#if builder.isFieldset}
						The change has to fit every blueprint, or none of them gets it.
					{/if}
					{#if own.length > 0}
						<ul class="mt-1 list-disc pl-4">
							{#each own as { handle, message }, index (index)}
								{const name = $derived(builder.nameOf(handle))}
								<li>{name ? `${name}: ` : ''}{message}</li>
							{/each}
						</ul>
					{/if}
				</Alert>
			{/if}
			{#if changes.length > 0}
				<ul class="flex flex-col gap-1" aria-label="Changes">
					{#each changes as change (`${change.kind}:${change.path}:${change.to}`)}
						<li>
							<ChangeRow
								icon={icons[change.kind]}
								label={nameOf(change)}
								value={resultOf(change)}
								affected={change.affected}
								total={change.blocked || change.uses}
							/>
						</li>
					{/each}
				</ul>
			{:else if isOk}
				<p class="text-muted-foreground">Fields and their values stay the same.</p>
			{/if}
			{#if consumers.length > 0}
				<ul class="flex flex-col gap-2" aria-label="Blueprints">
					{#each consumers as { area, owner, title, uses, errors } (`${area}/${owner}`)}
						<li class="border px-3 py-2">
							<div class="flex items-center justify-between gap-3">
								<span class="font-medium">{title}</span>
								<span class="text-xs text-muted-foreground">{usesOf(area, owner, uses)}</span>
							</div>
							{#each errors as message, index (index)}
								<p class="mt-1 text-danger-text">{message}</p>
							{/each}
						</li>
					{/each}
				</ul>
			{/if}
			{#if isOk && has('required')}
				<Alert variant="warning">
					Live pages stay on the site. The value is needed when they are published next time.
				</Alert>
			{/if}
			{#if isOk && has('localizable')}
				<Alert variant="warning">
					Translations will show the value of the default locale. Their own values stay in the
					files.
				</Alert>
			{/if}
			{#if isOk && has('renamed', 'handle', 'removed', 'type')}
				<Alert variant="warning">
					Templates and other code that read these fields need a manual change.
				</Alert>
			{/if}
			{#if isOk}
				<Alert variant="success">
					{has('renamed', 'type')
						? 'All values change together with the blueprint, or nothing does.'
						: 'All stored values are kept.'}
				</Alert>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			disabled={!isOk || builder.saving}
			onclick={() => {
				const { reviewed } = check!;
				open = false;
				void builder.save(reviewed);
			}}
		>
			Save changes
		</Button>
	{/snippet}
</Dialog>
