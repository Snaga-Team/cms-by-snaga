<script lang="ts" module>
	import type { EntryRow } from '../../server/content/content-types.ts';

	type Target = Pick<EntryRow, 'key' | 'title' | 'locales'> &
		Partial<Pick<EntryRow, 'place' | 'mayDelete'>>;
	type Action = 'publish' | 'unpublish' | 'delete';
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { adminPath, PAGES, thingOf, thingsOf } from '../../admin-path.ts';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Label from '../ui/Label.svelte';
	import SubstitutePage from './SubstitutePage.svelte';
	import { languageName } from '../../language-names.ts';

	/** Publishes, unpublishes or deletes any number of entries. Each one succeeds or fails alone. */
	interface Props {
		collection: string;
		publishIn: string[];
		/** Live entries of the collection have addresses. */
		hasPages: boolean;
		/** Keys of the entries where everything worked. */
		ondone?: (keys: string[]) => void;
	}
	let { collection, publishIn, hasPages, ondone }: Props = $props();

	const doneWords = { publish: 'published', unpublish: 'unpublished', delete: 'deleted' };
	const labels = { publish: 'Publish', unpublish: 'Unpublish', delete: 'Delete' };

	let open = $state(false);
	let action = $state<Action>('publish');
	let targets = $state.raw<Target[]>([]);
	let chosen = $state.raw<string[]>([]);
	let step = $state<'confirm' | 'working' | 'result'>('confirm');
	let finished = $state(0);
	let redirectTo = $state('');
	let failures = $state.raw<{ target: Target; reason: string }[]>([]);

	const count = (n: number) => `${n} ${n === 1 ? thingOf(collection) : thingsOf(collection)}`;
	const name = $derived(targets.length === 1 ? `“${targets[0]!.title}”` : count(targets.length));

	/** Locales of the entry where the action has something to do. */
	const localesFor = ({ locales }: Target, what: Action) =>
		locales
			.filter(({ locale, status }) => {
				if (!status || !publishIn.includes(locale)) return false;
				return what === 'publish' ? status !== 'published' : status !== 'draft';
			})
			.map(({ locale }) => locale);
	const options = $derived(
		publishIn
			.map((locale) => ({
				locale,
				entries: targets.filter((target) => localesFor(target, action).includes(locale)).length,
			}))
			.filter(({ entries }) => entries > 0),
	);
	const locked = $derived(targets.filter(({ mayDelete }) => mayDelete === false).length);
	const nested = $derived(targets.some(({ place }) => place && place.nested > 0));
	/** Something with an address leaves the site. */
	const leaves = $derived(
		hasPages &&
			action !== 'publish' &&
			targets.some(({ locales }) => locales.some(({ status }) => status && status !== 'draft')),
	);
	const possible = $derived(action === 'delete' ? locked < targets.length : options.length > 0);

	export function ask(what: Action, entries: Target[]) {
		action = what;
		// A page goes live after the pages above it, and leaves before them.
		const order = what === 'publish' ? 1 : -1;
		targets = entries.toSorted((a, b) => order * ((a.place?.depth ?? 0) - (b.place?.depth ?? 0)));
		const found = options.map(({ locale }) => locale);
		// A translation goes live only when someone chooses it.
		chosen = what === 'publish' ? found.slice(0, 1) : found;
		step = 'confirm';
		redirectTo = '';
		finished = 0;
		failures = [];
		open = true;
	}

	async function change(target: Target): Promise<string | undefined> {
		const path = `collections/${collection}/entries/${target.key}`;
		if (action === 'delete') {
			if (target.mayDelete === false) return 'Your role cannot delete it';
			const seen = Object.fromEntries(target.locales.map(({ locale, seen }) => [locale, seen]));
			const result = await api('DELETE', path, { seen, ...(redirectTo && { redirectTo }) });
			return result.ok ? undefined : (result.errors[0]?.message ?? result.message);
		}
		const reasons: string[] = [];
		const wanted = localesFor(target, action).filter((locale) => chosen.includes(locale));
		for (const locale of wanted) {
			const { seen } = target.locales.find((item) => item.locale === locale)!;
			const result = await api('POST', `${path}/${action}`, {
				locale,
				seen,
				...(action === 'unpublish' && redirectTo && { redirectTo }),
			});
			if (result.ok) continue;
			const reason = result.errors.map(({ message }) => message).join('. ') || result.message;
			reasons.push(chosen.length > 1 ? `${locale.toUpperCase()}: ${reason}` : reason);
		}
		return reasons.join('. ') || undefined;
	}

	async function run(event: SubmitEvent) {
		event.preventDefault();
		if (step !== 'confirm' || !possible) return;
		step = 'working';
		const what = action;
		const involved = targets.filter(
			(target) =>
				what === 'delete' || localesFor(target, what).some((locale) => chosen.includes(locale)),
		);
		const failed: typeof failures = [];
		const done: Target[] = [];
		for (const target of involved) {
			const reason = await change(target);
			if (reason) failed.push({ target, reason });
			else done.push(target);
			finished += 1;
		}
		failures = failed;
		targets = involved;
		changes.entries += 1;
		ondone?.(done.map(({ key }) => key));
		if (failed.length > 0) {
			step = 'result';
			return;
		}
		open = false;
		toast.success(`${done.length === 1 ? name : count(done.length)} ${doneWords[what]}`, {
			...(what === 'delete' && {
				description: 'You can restore it for 30 days.',
				duration: 10_000,
				action: { label: 'Undo', onClick: () => void undo(done) },
			}),
		});
	}

	/** Parents come back first, so nested pages find their place. */
	async function undo(deleted: Target[]) {
		let failed = 0;
		for (const { key } of deleted.toReversed()) {
			const result = await api('POST', `collections/${collection}/deleted/${key}/restore`, {});
			if (!result.ok) failed += 1;
		}
		changes.entries += 1;
		if (failed === 0) {
			toast.success(`${count(deleted.length)} restored as a draft`);
			return;
		}
		toast.error(`${count(failed)} not restored`, {
			action: {
				label: 'Open Deleted',
				onClick: () => void goto(`/admin/${adminPath(collection)}?view=deleted`),
			},
		});
	}
</script>

<Dialog
	bind:open
	title={step === 'result'
		? `${targets.length - failures.length} of ${count(targets.length)} ${doneWords[action]}`
		: `${labels[action]} ${name}?`}
>
	{#if step === 'result'}
		<ul class="flex flex-col">
			{#each failures as { target, reason } (target.key)}
				<li class="flex justify-between gap-6 border-b py-3 first:pt-0">
					<span class="font-medium wrap-anywhere">{target.title}</span>
					<span class="text-right text-muted-foreground">{reason}</span>
				</li>
			{/each}
		</ul>
	{:else}
		<form id="change-entries" class="flex flex-col gap-4" onsubmit={run}>
			{#if !possible}
				<p>
					{action === 'delete'
						? 'Your role cannot delete every translation of these.'
						: action === 'publish'
							? 'There are no drafts here that you can publish.'
							: 'Nothing here is on the site.'}
				</p>
			{:else if action === 'delete'}
				<p>
					All translations are deleted. What is published disappears from the site. You can restore
					it as a draft for 30 days.
				</p>
				{#if collection === PAGES && nested}
					<p>
						Nested pages that are not selected move to the top level. Their old addresses redirect
						to the new ones.
					</p>
				{/if}
				{#if locked > 0}<p>Your role cannot delete {count(locked)} of these.</p>{/if}
			{:else}
				{#if action === 'unpublish'}
					<p>
						The published version disappears from the site and its address stops working. The
						content stays as a draft.
					</p>
				{/if}
				<fieldset disabled={step === 'working'}>
					<legend class="mb-2 font-medium">Languages</legend>
					{#each options as { locale, entries } (locale)}
						<div class="flex min-h-8 items-center gap-2">
							<Checkbox
								id="change-{locale}"
								checked={chosen.includes(locale)}
								onCheckedChange={(on) =>
									(chosen = on ? [...chosen, locale] : chosen.filter((l) => l !== locale))}
							/>
							<Label for="change-{locale}">{languageName(locale)}</Label>
							{#if targets.length > 1}
								<span class="text-muted-foreground">{count(entries)}</span>
							{/if}
						</div>
					{/each}
				</fieldset>
			{/if}
			{#if possible && leaves}
				<SubstitutePage id="change-redirect" bind:value={redirectTo} />
			{/if}
			<p class="text-muted-foreground" role="status">
				{step === 'working' && targets.length > 1 ? `${finished} of ${targets.length}…` : ''}
			</p>
		</form>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>
			{step === 'result' || !possible ? 'Close' : 'Cancel'}
		</Button>
		{#if step === 'result'}
			{const first = $derived(failures[0]!.target)}
			<Button href="/admin/{adminPath(collection, first.key)}">
				<span class="max-w-60 truncate">Open {first.title}</span>
			</Button>
		{:else if possible}
			<Button
				type="submit"
				form="change-entries"
				variant={action === 'delete' ? 'destructive' : 'primary'}
				disabled={step === 'working' || (action !== 'delete' && chosen.length === 0)}
			>
				{labels[action]}
			</Button>
		{/if}
	{/snippet}
</Dialog>
