<script lang="ts">
	import Brush from '@lucide/svelte/icons/brush';
	import Globe from '@lucide/svelte/icons/globe';
	import Lock from '@lucide/svelte/icons/lock';
	import LogIn from '@lucide/svelte/icons/log-in';
	import MoveVertical from '@lucide/svelte/icons/move-vertical';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Redo2 from '@lucide/svelte/icons/redo-2';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Save from '@lucide/svelte/icons/save';
	import Trash2 from '@lucide/svelte/icons/trash';
	import Type from '@lucide/svelte/icons/type';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import type { Activity } from '../../server/visual/working-copies-types.ts';
	import { formatTime } from '../format.ts';
	import { firstNameOf, tellActivity } from './presence.ts';
	import type { SharedForm } from './shared-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';

	/** What people have done since the entry was opened. Git has the history of the files. */
	interface Props {
		form: SharedForm;
		/** Shows what it was done to. */
		onjump: (locale: string, path: string) => void;
	}
	let { form, onjump }: Props = $props();

	const icons: Record<Activity['kind'], typeof Type> = {
		joined: LogIn,
		changed: Type,
		styled: Brush,
		added: Plus,
		removed: Trash2,
		moved: MoveVertical,
		renamed: Pencil,
		locked: Lock,
		unlocked: Lock,
		saved: Save,
		resolved: Save,
		restored: RotateCcw,
		published: Globe,
	};
	let rows = $state.raw<Activity[]>();
	let hasFailed = $state(false);
	$effect(() => {
		// Any of these can mean something new.
		void [form.synced, form.people, form.stored];
		const timer = setTimeout(async () => {
			const found = await form.activity();
			hasFailed = found === undefined;
			rows = found ?? rows;
		}, 200);
		return () => clearTimeout(timer);
	});
	const isApple = /Mac|iP/.test(navigator.platform);
	const command = isApple ? 'Cmd' : 'Ctrl';
	/** In another language it cannot be told from here. */
	const isThere = ({ locale, path, kind }: Activity) =>
		path !== undefined && kind !== 'removed' && (locale !== form.locale || form.has(path));
</script>

<div class="max-h-100 overflow-y-auto">
	{#if hasFailed}
		<p class="p-4 text-danger-text" role="status">The list could not be loaded.</p>
	{:else if rows?.length === 0}
		<p class="p-4 text-muted-foreground">Nothing has happened yet.</p>
	{/if}
	<ol>
		{#each rows ?? [] as row (row.id)}
			{const Icon = $derived(icons[row.kind])}
			<li class="border-b px-4 py-3">
				<Caption tracked>
					{formatTime(row.time)}&ensp;{firstNameOf(row.by.name)}{#if row.locale !== form.locale}
						{` · ${row.locale}`}{/if}
				</Caption>
				{#snippet text()}
					<Icon class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class="min-w-0 wrap-anywhere">{tellActivity(row)}</span>
				{/snippet}
				{#if isThere(row)}
					<button
						type="button"
						class="-mx-1 mt-1 flex w-full cursor-pointer gap-2 p-1 text-left font-medium hover:bg-accent"
						onclick={() => onjump(row.locale, row.path!)}
					>
						{@render text()}
					</button>
				{:else}
					<p class="mt-1 flex gap-2 py-1 font-medium">{@render text()}</p>
				{/if}
			</li>
		{/each}
	</ol>
</div>
{#if form.mayEdit}
	<div class="flex flex-col gap-1 p-3">
		{#each [{ label: 'Undo my change', keys: `${command}+Z`, icon: Undo2, isOn: form.canUndo, run: form.undo }, { label: 'Redo', keys: `${command}+Shift+Z`, icon: Redo2, isOn: form.canRedo, run: form.redo }] as { label, keys, icon: Icon, isOn, run } (label)}
			<Button variant="ghost" class="justify-start! px-1!" disabled={!isOn} onclick={run}>
				<Icon aria-hidden="true" />
				{label}
				<kbd class="ml-auto font-mono text-xs text-muted-foreground">{keys}</kbd>
			</Button>
		{/each}
	</div>
{/if}
