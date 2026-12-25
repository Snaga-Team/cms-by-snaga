<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { adminPath, PAGES, thingOf } from '../../admin-path.ts';
	import type { LocaleStatus } from '../../server/content/content-types.ts';
	import { api } from '../api.ts';
	import { changes } from '../changes.svelte.ts';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import SubstitutePage from './SubstitutePage.svelte';

	interface Target {
		collection: string;
		key: string;
		title: string;
		locales: LocaleStatus[];
		/** Pages right under this one. */
		nested?: number | undefined;
	}
	interface Props {
		/** There are edits that were never saved. Undo does not bring them back. */
		dirty?: boolean;
		/** Live entries of the collection have addresses. */
		hasPages: boolean;
		ondeleted?: () => void;
	}
	let { dirty = false, hasPages, ondeleted }: Props = $props();

	let target = $state.raw<Target>();
	let confirming = $state(false);
	let redirectTo = $state('');

	const names = $derived(
		(target?.locales ?? [])
			.filter(({ status }) => status)
			.map(({ locale }) => locale.toUpperCase()),
	);
	const isLive = $derived(
		target?.locales.some(
			({ status }) => status === 'published' || status === 'unpublished-changes',
		),
	);

	export function ask(entry: Target) {
		target = entry;
		redirectTo = '';
		confirming = true;
	}

	async function remove({ collection, key, title, locales }: Target) {
		const seen = Object.fromEntries(locales.map(({ locale, seen }) => [locale, seen]));
		const result = await api('DELETE', `collections/${collection}/entries/${key}`, {
			seen,
			...(redirectTo && { redirectTo }),
		});
		if (!result.ok) {
			toast.error(`The ${thingOf(collection)} was not deleted`, {
				description: result.errors[0]?.message ?? result.message,
			});
			// The list may be out of date.
			changes.entries += 1;
			return;
		}
		// The toast outlives this component, so Undo uses only what is here.
		toast.success(`“${title}” deleted`, {
			duration: 10_000,
			action: { label: 'Undo', onClick: () => void undo(collection, key) },
		});
		changes.entries += 1;
		ondeleted?.();
	}

	async function undo(collection: string, key: string) {
		const result = await api('POST', `collections/${collection}/deleted/${key}/restore`, {});
		if (result.ok) {
			changes.entries += 1;
			toast.success(`${collection === PAGES ? 'Page' : 'Entry'} restored as a draft`, {
				action: {
					label: 'Open',
					onClick: () => void goto(`/admin/${adminPath(collection, key)}`),
				},
			});
			return;
		}
		toast.error(`The ${thingOf(collection)} was not restored`, {
			description: result.message,
			action: {
				label: 'Open Deleted',
				onClick: () => void goto(`/admin/${adminPath(collection)}?view=deleted`),
			},
		});
	}
</script>

<AlertDialog
	bind:open={confirming}
	destructive
	title="Delete “{target?.title}”?"
	description="{names.length > 1
		? `All translations are deleted: ${names.join(', ')}. `
		: ''}{isLive ? 'It disappears from the site. ' : ''}{target?.nested
		? `${target.nested === 1 ? 'Its nested page moves' : `Its ${target.nested} nested pages move`} to the top level, and ${target.nested === 1 ? 'its old address redirects' : 'their old addresses redirect'} there. `
		: ''}You can restore it as a draft for 30 days.{dirty ? ' Your unsaved changes are lost.' : ''}"
	confirm="Delete {thingOf(target?.collection ?? '')}"
	onconfirm={() => target && void remove(target)}
	children={isLive && hasPages ? substitute : undefined}
/>

{#snippet substitute()}
	<SubstitutePage id="delete-redirect" bind:value={redirectTo} />
{/snippet}
