<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { sectionOf, SIDEBAR } from '../../field-types.ts';
	import Caption from '../ui/Caption.svelte';
	import Tabs from '../ui/Tabs.svelte';
	import DraftAlerts from './DraftAlerts.svelte';
	import DraftSections from './DraftSections.svelte';

	/** Fields of the blueprint, with what is wrong with the draft above them. */
	type Props = Omit<ComponentProps<typeof DraftSections>, 'tab'> &
		ComponentProps<typeof DraftAlerts> & {
			/** The parent shows the fields of the Sidebar tab itself. */
			hasSidebar: boolean;
		};
	let { form, thing, hasSidebar, ...rest }: Props = $props();

	const tabs = $derived(
		form.openTabs
			.filter(({ handle }) => !hasSidebar || handle !== SIDEBAR)
			.map(({ handle: value, label }) => ({ value, label })),
	);
	/** The open tab may be gone after a condition hid all of its fields. */
	const open = $derived(
		form.openTabs.find(
			({ handle }) => handle === form.tab && tabs.some((t) => t.value === handle),
		) ?? form.openTabs.find(({ handle }) => handle === tabs[0]?.value),
	);
	const errorsIn = (tab: string) => {
		const sections = form.tabs.find(({ handle }) => handle === tab)?.sections ?? [];
		return form.errors.filter(({ handle }) => {
			const field = form.fieldAt(handle);
			return field && sections.some((one) => one.handle === sectionOf(form.tabs, field));
		}).length;
	};

	/** Left in the file after the field was removed from the blueprint. */
	const leftovers = $derived(
		// The CMS keeps the author itself.
		Object.entries(form.base).filter(
			([handle]) => handle !== 'author' && !form.fields.some((f) => f.handle === handle),
		),
	);
</script>

<DraftAlerts {form} {thing} />
{#if open && tabs.length > 1}
	<Tabs label="Fields" value={open.handle} {tabs} onchange={(value) => (form.tab = value)}>
		{#snippet tab({ value, label })}
			{const errors = $derived(errorsIn(value))}
			{label}
			{#if errors > 0}
				<span class="ml-1 bg-destructive-subtle px-1 text-xs text-destructive-subtle-foreground">
					{errors}<span class="sr-only"> {errors === 1 ? 'mistake' : 'mistakes'}</span>
				</span>
			{/if}
		{/snippet}
		<DraftSections {form} tab={open} {...rest} />
	</Tabs>
{:else if open}
	<DraftSections {form} tab={open} {...rest} />
{/if}
{#if leftovers.length > 0}
	<section class="mt-8 border-t pt-6" aria-labelledby="leftovers">
		<h2 id="leftovers" class="font-medium">Not in the blueprint</h2>
		<p class="mt-1 text-muted-foreground">
			The file has these values, but the blueprint has no such fields. They stay as they are.
		</p>
		<dl class="mt-4 flex flex-col gap-3">
			{#each leftovers as [handle, value] (handle)}
				<div>
					<Caption verbatim as="dt">{handle}</Caption>
					<dd class="mt-1 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
						{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
					</dd>
				</div>
			{/each}
		</dl>
	</section>
{/if}
