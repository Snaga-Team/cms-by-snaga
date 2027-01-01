<script lang="ts">
	import { goto } from '$app/navigation';
	import Bell from '@lucide/svelte/icons/bell';
	import { DropdownMenu as Menu } from 'bits-ui';
	import type {
		NotificationKind,
		NotificationView,
	} from '../../server/content/notifications-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { formatAgo } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import DropdownMenu from '../ui/DropdownMenu.svelte';

	/** The open page: moving to another one is a good moment to look for news. */
	let { path }: { path: string } = $props();

	let result = $state.raw<ApiResult<NotificationView[]>>();
	/** The last list that arrived. A failed update does not hide it. */
	let list = $state.raw<NotificationView[]>([]);
	const unread = $derived(list.filter((item) => item.unread));

	let latest = 0;
	async function load() {
		const id = ++latest;
		const next = await api('GET', 'notifications');
		// `read` or a later load has been faster.
		if (id !== latest) return;
		result = next;
		if (next.ok) list = next.data;
	}
	$effect(() => {
		if (path !== undefined) void load();
	});
	$effect(() => {
		const update = () => void (document.visibilityState === 'visible' && load());
		const timer = setInterval(update, 60_000);
		document.addEventListener('visibilitychange', update);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', update);
		};
	});

	async function read(items: NotificationView[]) {
		const ids = items.filter((item) => item.unread).map(({ id }) => id);
		if (ids.length === 0) return;
		latest += 1;
		list = list.map((item) => (ids.includes(item.id) ? { ...item, unread: false } : item));
		await api('POST', 'notifications/read', { ids });
	}

	/** Goes after the name of the person, which news from the server does not have. */
	const say: Record<NotificationKind, (title: string) => string> = {
		request: (title) => `sent “${title}” for review`,
		approved: (title) => `approved “${title}”`,
		changes: (title) => `requested changes to “${title}”`,
		published: (title) => `published “${title}”`,
		'import-done': (title) => `Import of “${title}” is finished`,
		'import-stopped': (title) => `Import of “${title}” has stopped`,
		'import-review': () => 'sent imported entries for review',
	};
</script>

<DropdownMenu class="w-90 max-w-[calc(100vw-1rem)] p-0!" sideOffset={18}>
	{#snippet trigger(props)}
		<Button
			{...props}
			variant="ghost"
			size="icon-sm"
			class="relative ml-1 data-[state=open]:bg-secondary"
			aria-label={unread.length > 0 ? `Notifications, ${unread.length} unread` : 'Notifications'}
		>
			<Bell aria-hidden="true" />
			{#if unread.length > 0}
				<span class="absolute top-1 right-1 size-1.5 bg-primary" aria-hidden="true"></span>
			{/if}
		</Button>
	{/snippet}
	<div class="flex h-11 items-center justify-between px-4">
		<span class="font-medium">Notifications</span>
		{#if list.length > 0}
			<!-- Stays when all is read: the focus is on it then. -->
			<Menu.Item
				closeOnSelect={false}
				disabled={unread.length === 0}
				onSelect={() => void read(unread)}
				class="cursor-pointer text-muted-foreground outline-none data-disabled:opacity-50 data-highlighted:text-foreground data-highlighted:underline"
			>
				Mark all as read
			</Menu.Item>
		{/if}
	</div>
	<div class="max-h-100 overflow-y-auto">
		{#each list as item (item.id)}
			<Menu.Item
				class="flex cursor-pointer items-start gap-3 border-t px-4 py-3 outline-none data-highlighted:bg-accent"
				onSelect={async () => {
					// First, or the next page loads the list from before.
					await read([item]);
					await goto(`/admin/${item.path}`);
				}}
			>
				<span class="min-w-0 grow wrap-anywhere">
					<span class="block">{item.actor} {say[item.kind](item.title)}</span>
					<span class="mt-1 block text-muted-foreground">
						{item.place} · {formatAgo(item.created)}
					</span>
				</span>
				{#if item.unread}
					<span class="mt-0.5 size-2 shrink-0 bg-primary">
						<span class="sr-only">Unread</span>
					</span>
				{/if}
			</Menu.Item>
		{:else}
			<p class="border-t px-4 py-6 text-muted-foreground" role="status">
				{!result
					? 'Loading…'
					: result.ok
						? 'Nothing new. Review requests and their results appear here.'
						: result.message}
			</p>
		{/each}
	</div>
</DropdownMenu>
