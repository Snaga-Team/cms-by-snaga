<script lang="ts">
	import type { DashboardView } from '../../server/dashboard/dashboard-types.ts';
	import { widgets, type Widget } from '../../widgets.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	interface Props {
		view: DashboardView;
		onapply: (widget: Widget) => void;
	}
	let { view, onapply }: Props = $props();

	let open = $state(false);
	let draft = $state<Widget>({ type: 'recent', width: 2 });
	let from: HTMLElement | null = null;
	export function ask(widget: Widget) {
		from = document.activeElement as HTMLElement | null;
		draft = { ...widget };
		open = true;
	}
	const { title, widths } = $derived(widgets[draft.type]);

	function apply() {
		const { type, width, collection, mine, form } = $state.snapshot(draft);
		onapply({
			type,
			width,
			...(collection && { collection }),
			...(mine && { mine }),
			...(form && { form }),
		});
		open = false;
	}
	const optionsOf = (items: { handle: string; title: string }[]) =>
		items.map(({ handle, title }) => ({ value: handle, label: title }));
</script>

<Dialog
	bind:open
	{title}
	description="Applies to your dashboard only."
	class="max-w-96"
	focus="widget-width"
	onCloseAutoFocus={(event) => {
		event.preventDefault();
		from?.focus();
	}}
>
	<div class="flex flex-col gap-4">
		<Field id="widget-width" label="Width">
			{#snippet children(attributes)}
				<Select
					{...attributes}
					value={String(draft.width)}
					options={widths.map((width) => ({
						value: String(width),
						label: width === 4 ? 'Full width' : `${width} of 4 columns`,
					}))}
					onchange={(width) => (draft.width = Number(width))}
				/>
			{/snippet}
		</Field>
		{#if draft.type === 'recent'}
			<Field id="widget-collection" label="Collection">
				{#snippet children(attributes)}
					<Select
						{...attributes}
						value={draft.collection ?? ''}
						placeholder="All collections"
						emptyLabel="All collections"
						options={optionsOf(view.collections)}
						onchange={(collection) => (draft.collection = collection)}
					/>
				{/snippet}
			</Field>
			<Field id="widget-whose" label="Show first">
				{#snippet children(attributes)}
					<Select
						{...attributes}
						value={draft.mine ? 'mine' : 'all'}
						options={[
							{ value: 'all', label: 'All entries' },
							{ value: 'mine', label: 'My entries' },
						]}
						onchange={(whose) => (draft.mine = whose === 'mine')}
					/>
				{/snippet}
			</Field>
		{:else if draft.type === 'submissions'}
			<Field id="widget-form" label="Form">
				{#snippet children(attributes)}
					<Select
						{...attributes}
						value={draft.form ?? ''}
						placeholder="All forms"
						emptyLabel="All forms"
						options={optionsOf(view.forms)}
						onchange={(form) => (draft.form = form)}
					/>
				{/snippet}
			</Field>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button onclick={apply}>Apply</Button>
	{/snippet}
</Dialog>
