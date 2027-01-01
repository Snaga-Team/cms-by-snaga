<script lang="ts">
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import PanelLeft from '@lucide/svelte/icons/panel-left';
	import Search from '@lucide/svelte/icons/search';
	import { Tooltip as TooltipPrimitive } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import type { SignedInData } from '../server/handle.ts';
	import { navigation, sectionIn } from './navigation.ts';
	import { isMac, palette } from './search/palette.svelte.ts';
	import { setSidebarCollapsed } from './utilities/preferences.ts';
	import { siteName } from './access/roles.ts';
	import GitStatus from './git/GitStatus.svelte';
	import Notifications from './content/Notifications.svelte';
	import Button from './ui/Button.svelte';
	import Caption from './ui/Caption.svelte';
	import DropdownMenu from './ui/DropdownMenu.svelte';
	import HomeLink from './ui/HomeLink.svelte';
	import Kbd from './ui/Kbd.svelte';
	import Tooltip from './ui/Tooltip.svelte';
	import UserMenu from './UserMenu.svelte';
	import MenuItem from './ui/MenuItem.svelte';
	import { initially } from './initially.ts';

	type Props = { data: SignedInData; children: Snippet };
	let { data, children }: Props = $props();

	let collapsed = $state(initially(() => data.sidebarCollapsed));
	const section = $derived(sectionIn(data.path));
	const menu = $derived(
		navigation
			.map(({ label, items }) => ({
				label,
				items: items.filter(({ path }) => path === '' || data.sections.includes(path)),
			}))
			.filter(({ items }) => items.length > 0),
	);
	const group = $derived(menu.find(({ items }) => items.some((i) => i.path === section)));
	const current = $derived(group?.items.find((item) => item.path === section));
	const title = $derived(
		current?.label ??
			(data.path.split('/')[0] === 'profile'
				? 'My profile'
				: data.path === 'entries'
					? 'Entries'
					: section === 'users' || section === 'roles'
						? 'Access restricted'
						: 'Page not found'),
	);

	let main: HTMLElement;
	$effect(() => {
		// The page itself does not scroll, so SvelteKit cannot do this.
		if (data.path !== undefined) main.scrollTop = 0;
	});

	function toggleSidebar() {
		collapsed = !collapsed;
		setSidebarCollapsed(collapsed);
	}
</script>

<TooltipPrimitive.Provider delayDuration={300}>
	<a
		href="#main"
		class="sr-only z-50 bg-background p-2 focus:not-sr-only focus:absolute"
		data-sveltekit-reload
	>
		Skip to content
	</a>
	<div
		class={[
			'grid h-(--screen) grid-rows-[3.5rem_minmax(0,1fr)]',
			collapsed ? 'grid-cols-[3.75rem_minmax(0,1fr)]' : 'grid-cols-[15rem_minmax(0,1fr)]',
		]}
	>
		<header class="col-span-2 flex items-center border-b bg-sidebar pr-5 pl-3 whitespace-nowrap">
			<div class="flex min-w-0 flex-1 items-center max-sm:min-w-fit">
				<Button
					variant="ghost"
					size="icon-sm"
					onclick={toggleSidebar}
					aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
					aria-expanded={!collapsed}
					aria-controls="main-menu"
				>
					<PanelLeft aria-hidden="true" />
				</Button>
				<HomeLink class="mr-3 ml-3" />
				<nav aria-label="Breadcrumb" class="min-w-0 truncate max-sm:hidden">
					<span class="mr-2 text-muted-foreground" aria-hidden="true">/</span>
					<span class="font-medium">{data.siteName}</span>
					<span class="mx-2 text-muted-foreground" aria-hidden="true">/</span>
					<span class="text-muted-foreground" aria-current="page">{title}</span>
				</nav>
			</div>
			<button
				type="button"
				aria-haspopup="dialog"
				aria-keyshortcuts={isMac() ? 'Meta+K' : 'Control+K'}
				onclick={() => (palette.open = true)}
				class="mx-3 flex h-9 w-110 max-sm:mx-0 min-w-0 shrink cursor-pointer items-center gap-2 border bg-background px-3 text-left text-muted-foreground hover:bg-muted max-lg:size-8 max-lg:shrink-0 max-lg:justify-center max-lg:px-0"
			>
				<Search class="size-4 shrink-0" aria-hidden="true" />
				<span class="min-w-0 flex-1 truncate max-lg:sr-only">Search content, assets, actions…</span>
				<span class="contents max-lg:hidden" aria-hidden="true">
					<Kbd>{isMac() ? 'Cmd' : 'Ctrl'}+K</Kbd>
				</span>
			</button>
			<div class="flex flex-1 items-center justify-end">
				{#if data.sections.includes('git')}<GitStatus path={data.path} />{/if}
				{#if data.domains.length > 0}
					<DropdownMenu>
						{#snippet trigger(props)}
							<Button {...props} variant="ghost" size="sm">
								View site
								<ChevronDown aria-hidden="true" />
							</Button>
						{/snippet}
						{#each data.domains as { href, host, locales } (href)}
							<MenuItem>
								{#snippet child({ props })}
									<a {...props} {href} data-sveltekit-reload>
										<span>{host}</span>
										<span class="ml-auto pl-4 text-xs text-muted-foreground">
											{locales.map(siteName).join(', ')}
										</span>
									</a>
								{/snippet}
							</MenuItem>
						{/each}
					</DropdownMenu>
				{:else}
					<Button variant="ghost" size="sm" href="/" data-sveltekit-reload>
						View site
						<ArrowUpRight aria-hidden="true" />
					</Button>
				{/if}
				{#if !data.demo}<Notifications path={data.path} />{/if}
				<div class="mr-2 ml-3 h-5 w-px bg-border max-sm:hidden"></div>
				<UserMenu user={data.user} />
			</div>
		</header>

		<nav
			id="main-menu"
			aria-label="Main"
			class="relative flex flex-col overflow-x-hidden overflow-y-auto border-r bg-sidebar px-2 py-3"
		>
			{#each menu as { label, items }, index (index)}
				<div class={{ 'mt-auto': items[0]?.path === 'settings' }}>
					{#if label && collapsed}
						<div class="mx-auto my-2.5 h-px w-4 bg-border"></div>
					{:else if label}
						<Caption as="h2" tracked class="px-3.5 pt-4.5 pb-2">
							{label}
						</Caption>
					{/if}
					<ul class="flex flex-col gap-0.5" aria-label={label}>
						{#each items as item (item.path)}
							<li>
								<Tooltip text={item.label} side="right" disabled={!collapsed}>
									{#snippet children(props)}
										<a
											{...props}
											href="/admin{item.path && `/${item.path}`}"
											aria-label={collapsed ? item.label : undefined}
											aria-current={item === current ? 'page' : undefined}
											class="flex h-8 items-center gap-2.5 border-l-2 border-transparent pr-3 pl-3 font-medium text-muted-foreground hover:bg-sidebar-accent aria-[current=page]:border-sidebar-primary aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-foreground"
										>
											<item.icon class="size-4 shrink-0" aria-hidden="true" />
											{#if !collapsed}{item.label}{/if}
										</a>
									{/snippet}
								</Tooltip>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
		</nav>

		<div class="relative min-h-0">
			<span class="absolute -top-0.5 -left-0.5 z-10 size-1 bg-tech-mark" aria-hidden="true"></span>
			<main
				bind:this={main}
				id="main"
				tabindex="-1"
				class="h-full overflow-y-auto p-6 outline-none has-data-full-height:flex has-data-full-height:flex-col lg:px-10 lg:pt-8 lg:pb-10"
			>
				<!-- A page with `data-full-height` takes the whole height and width, as its bar has to. -->
				<div
					class="mx-auto max-w-400 has-data-full-height:mx-0 has-data-full-height:flex has-data-full-height:max-w-none has-data-full-height:shrink-0 has-data-full-height:grow has-data-full-height:flex-col"
				>
					{@render children()}
				</div>
			</main>
		</div>
	</div>
</TooltipPrimitive.Provider>
