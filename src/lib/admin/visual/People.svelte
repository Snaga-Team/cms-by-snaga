<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Clock from '@lucide/svelte/icons/clock';
	import Info from '@lucide/svelte/icons/info';
	import MousePointer2 from '@lucide/svelte/icons/mouse-pointer-2';
	import Type from '@lucide/svelte/icons/type';
	import Users from '@lucide/svelte/icons/users';
	import X from '@lucide/svelte/icons/x';
	import { Popover } from 'bits-ui';
	import { tick } from 'svelte';
	import type { CopyPerson } from '../../server/visual/copy-types.ts';
	import { breakpointOf } from './canvas.ts';
	import type { Presence } from './presence.svelte.ts';
	import { firstNameOf } from './presence.ts';
	import type { SharedForm } from './shared-form.svelte.ts';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Face from '../ui/Face.svelte';
	import Switch from '../ui/Switch.svelte';
	import SessionActivity from './SessionActivity.svelte';

	/** Who else has the entry open, in any locale, and what they have done. */
	interface Props {
		form: SharedForm;
		presence: Presence;
		/** Shows it once and puts the focus there. */
		onjump: (locale: string, path: string) => void;
	}
	let { form, presence, onjump }: Props = $props();
	const id = $props.id();

	let open = $state(false);
	let isActivity = $state(false);
	let content = $state<HTMLElement | null>(null);
	const { people } = $derived(presence);
	const { following } = $derived(presence);
	/** Someone with two tabs is one person. */
	const faces = $derived([...new Map(people.map((person) => [person.id, person])).values()]);
	const views = { form: 'Form', split: 'Split', visual: 'Visual' };
	const placeOf = ({ view, locale, width }: CopyPerson) =>
		[views[view], locale.toUpperCase(), view === 'visual' && width && breakpointOf(width).label]
			.filter(Boolean)
			.join(' · ');

	/** The pressed button is gone, so the focus goes to the one in its place. */
	async function focus(name: string) {
		await tick();
		content?.querySelector<HTMLElement>(`[data-focus="${name}"]`)?.focus();
	}
	function jump(locale: string, path: string) {
		open = false;
		onjump(locale, path);
	}
	let hasJumped = false;
</script>

{#snippet row(person: CopyPerson)}
	{const { name, moving, editing, selected, locale } = $derived(person)}
	{const path = $derived(editing ?? selected)}
	{const target = $derived(following && presence.followed?.client === person.client)}
	<li class="flex flex-col gap-2 border-b p-4">
		<div class="flex items-center gap-2">
			<Face {person} />
			<Caption tracked class="min-w-0">
				{name} / {placeOf(person)}
			</Caption>
		</div>
		{#if moving}
			<p class="py-1 text-muted-foreground">Moving {form.labelOf(moving)}</p>
		{:else if path}
			<button
				type="button"
				class="-mx-1 flex cursor-pointer items-center gap-2 p-1 text-left font-medium hover:bg-accent"
				onclick={() => {
					hasJumped = true;
					jump(locale, path);
				}}
			>
				{#if editing}
					<Type class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class="min-w-0 truncate">Editing {form.labelOf(path)}</span>
				{:else}
					<MousePointer2 class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span class="min-w-0 truncate">Jump to {form.labelOf(path)}</span>
				{/if}
			</button>
		{:else}
			<p class="py-1 text-muted-foreground">Viewing</p>
		{/if}
		{#if !target}
			<Button
				variant="outline"
				class="w-full"
				onclick={() => {
					presence.follow(person);
					void focus('stop');
				}}
			>
				Follow {firstNameOf(name)}
			</Button>
		{/if}
	</li>
{/snippet}

<Popover.Root
	bind:open
	onOpenChange={(next) => {
		if (next) isActivity = false;
	}}
>
	<Popover.Trigger>
		{#snippet child({ props })}
			<button
				{...props}
				aria-label={faces.length > 0
					? `Also here: ${faces.map(({ name }) => name).join(', ')}`
					: 'People on this page'}
				title={faces.length > 0 ? undefined : 'People on this page'}
				class={[
					'flex h-8 shrink-0 cursor-pointer items-center gap-1 px-1 hover:bg-secondary data-[state=open]:bg-secondary',
					faces.length === 0 && 'max-sm:hidden',
				]}
			>
				{#each faces.slice(0, 3) as person (person.id)}<Face {person} />{:else}
					<Users class="mx-1 size-4 text-muted-foreground" aria-hidden="true" />
				{/each}
				{#if faces.length > 3}
					<span class="text-xs text-muted-foreground">+{faces.length - 3}</span>
				{/if}
			</button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Portal>
		<Popover.Content
			bind:ref={content}
			align="end"
			sideOffset={4}
			aria-labelledby="{id}-title"
			class="z-50 w-80 border bg-popover text-popover-foreground outline-none"
			onCloseAutoFocus={(event) => {
				// The focus is on its way to what was asked for.
				if (hasJumped) event.preventDefault();
				hasJumped = false;
			}}
		>
			<div class="flex h-13 items-center gap-2 border-b px-4">
				{#if isActivity}
					<Button
						variant="ghost"
						size="icon-sm"
						class="-ml-2"
						aria-label="Back to people"
						data-focus="back"
						onclick={() => {
							isActivity = false;
							void focus('activity');
						}}
					>
						<ArrowLeft aria-hidden="true" />
					</Button>
				{/if}
				<h2 id="{id}-title" class="text-base font-bold">
					{isActivity ? 'Session activity' : 'People on this page'}
				</h2>
				{#if !form.mayEdit && form.ready}<Badge class="bg-secondary!">Read-only</Badge>{/if}
				<Popover.Close>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="ghost"
							size="icon-sm"
							class="-mr-2 ml-auto"
							aria-label="Close"
						>
							<X aria-hidden="true" />
						</Button>
					{/snippet}
				</Popover.Close>
			</div>
			{#if isActivity}
				<SessionActivity
					{form}
					onjump={(locale, path) => {
						hasJumped = true;
						jump(locale, path);
					}}
				/>
			{:else}
				<div class="max-h-[calc(var(--screen)-8rem)] overflow-y-auto">
					{#if following}
						<div class="flex flex-col gap-3 border-b p-4">
							<div
								class="flex gap-2 bg-info-subtle p-2.5 text-info-subtle-foreground"
								role="status"
							>
								<Info class="size-5 shrink-0" aria-hidden="true" />
								<p class="min-w-0">
									<span class="font-medium">Following {firstNameOf(following.name)}</span>
									{#if presence.followed}<br />{placeOf(presence.followed)}{/if}
								</p>
							</div>
							<Button
								variant="outline"
								data-focus="stop"
								onclick={() => {
									presence.stop();
									void focus('activity');
								}}
							>
								Stop following
							</Button>
						</div>
					{/if}
					{#if people.length > 0}
						<ul>
							{#each people as person (person.client)}{@render row(person)}{/each}
						</ul>
						<div class="flex flex-col gap-3 border-b p-4">
							{#each [['cursors', 'Show cursors'], ['selections', 'Remote selections'], ['names', 'Show names']] as const as [name, label] (name)}
								<label class="flex items-center justify-between gap-4">
									{label}
									<Switch
										bind:checked={
											() => presence.settings[name], (on) => presence.set({ [name]: on })
										}
									/>
								</label>
							{/each}
						</div>
					{:else}
						<p class="border-b p-4 text-muted-foreground">Nobody else is here now.</p>
					{/if}
					<div class="flex flex-col gap-2 p-3">
						<Button
							variant="ghost"
							class="justify-start! px-1!"
							data-focus="activity"
							onclick={() => {
								isActivity = true;
								void focus('back');
							}}
						>
							<Clock aria-hidden="true" />
							View session activity
						</Button>
						{#if !form.mayEdit && people.length > 0}
							<p class="px-1 text-muted-foreground">
								Following another user keeps your existing access level.
							</p>
						{/if}
					</div>
				</div>
			{/if}
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
