<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import type { Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { changesOf, showValue } from '../../merge.ts';
	import type { DraftForm } from './draft-form.svelte.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import ResolveConflict from './ResolveConflict.svelte';

	/** Cards beside the fields: a clash with the disk, and what is left to translate. */
	interface Props {
		form: DraftForm;
		/** Goes between the two. */
		children?: Snippet;
	}
	let { form, children }: Props = $props();
	/** Edits on the disk that go together with those of the form. */
	const compatible = $derived(
		Object.keys(changesOf(form.base, form.theirs ?? form.base)).length - form.conflicts.length,
	);
</script>

{#if form.newer}
	<Card as="section" padding={6} aria-labelledby="paused">
		<h2 id="paused" class="text-base font-semibold">Content changed on disk</h2>
		<div class="my-4 flex flex-col gap-4">
			<Alert variant="warning">
				The file changed outside Snaga. Saving and publishing are paused.
			</Alert>
			{#if compatible > 0}
				<p class="flex items-center gap-2">
					<Check class="size-4 shrink-0" aria-hidden="true" />
					{count(compatible, 'compatible edit')}
				</p>
			{/if}
			<p class="flex items-start gap-2">
				<TriangleAlert class="mt-0.5 size-4 shrink-0 text-warning-text" aria-hidden="true" />
				<span class="min-w-0 wrap-anywhere">
					{count(form.conflicts.length, 'conflict')}: {form.conflicts.map(form.labelOf).join(', ')}
				</span>
			</p>
		</div>
		<Button onclick={() => (form.comparing = true)}>Review changes</Button>
	</Card>
{/if}
{@render children?.()}
{#if form.isTranslation && form.origin}
	<section class="bg-card p-4 text-card-foreground" aria-labelledby="translation">
		<h2 id="translation" tabindex="-1" class="text-lg font-semibold outline-none">Translation</h2>
		{#if form.todo.length > 0}
			<ul class="mt-2">
				{#each form.todo as { handle, label, state } (handle)}
					<li>
						<button
							type="button"
							class="flex min-h-10 w-full cursor-pointer items-center justify-between gap-4 text-left text-muted-foreground hover:text-foreground"
							onclick={() => void form.focusField(handle)}
						>
							<span class="min-w-0 truncate">{label}</span>
							<Badge>
								<span
									class={[
										'size-1.5',
										state === 'Outdated' ? 'bg-warning' : 'border border-danger-text',
									]}
									aria-hidden="true"
								></span>
								{state}
							</Badge>
						</button>
					</li>
				{/each}
			</ul>
			<p class="mt-2 text-muted-foreground">Missing fields use {form.originName}.</p>
		{:else}
			<p class="mt-2 text-muted-foreground">Up to date with {form.originName}.</p>
		{/if}
		{#if form.waiting.length > 0}
			<h3 class="mt-6 font-semibold">Without an element</h3>
			<p class="mt-1 text-muted-foreground">
				{form.originName} no longer has the elements of these texts. They are kept, but the site does
				not show them.
			</p>
			<ul class="mt-2 flex flex-col gap-2">
				{#each form.waiting as one (`${one.handle}.${one.id}.${one.prop}`)}
					{const text = $derived(showValue(one.value, form.names))}
					<li class="border p-3">
						<p class="max-h-40 overflow-y-auto wrap-anywhere whitespace-pre-wrap">{text}</p>
						<div class="mt-2 flex flex-wrap gap-2">
							<Button
								variant="outline"
								size="sm"
								aria-label="Copy {text.slice(0, 40)}"
								onclick={() =>
									void navigator.clipboard.writeText(text).then(
										() => toast('Text copied', { id: 'waiting' }),
										() => toast.error('The browser did not let it copy', { id: 'waiting' }),
									)}
							>
								Copy text
							</Button>
							{#if form.mayEdit && form.ready}
								<Button
									variant="ghost"
									size="sm"
									aria-label="Delete {text.slice(0, 40)}"
									onclick={() => {
										form.forget(one);
										document.getElementById('translation')?.focus();
									}}
								>
									Delete
								</Button>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

{#if form.theirs}
	<ResolveConflict
		bind:open={form.comparing}
		fields={form.conflicts.map((handle) => ({ handle, label: form.labelOf(handle) }))}
		base={form.base}
		mine={form.values}
		theirs={form.theirs}
		show={form.show}
		onresolve={form.resolve}
	/>
{/if}
