<script lang="ts">
	import type { GroupPerson } from '../../server/access/groups-types.ts';
	import { count } from '../format.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	interface Props {
		open: boolean;
		group: string;
		/** Without the current members. */
		people: GroupPerson[];
		onadd: (ids: string[]) => void;
	}
	let { open = $bindable(), group, people, onadd }: Props = $props();

	let search = $state('');
	let chosen = $state<string[]>([]);
	const shown = $derived(
		people.filter(({ name, email }) =>
			`${name} ${email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);

	function toggle(id: string, on: boolean) {
		chosen = on ? [...chosen, id] : chosen.filter((other) => other !== id);
	}
	function add(event: SubmitEvent) {
		event.preventDefault();
		if (chosen.length === 0) return;
		onadd(chosen);
		open = false;
	}
</script>

<Dialog
	bind:open
	title="Add members to {group}"
	description="Select project users. Their roles will stay the same."
>
	<form id="members-form" class="flex flex-col gap-4" onsubmit={add}>
		<Field id="members-search" label="Search by name or email">
			{#snippet children(control)}
				<Input {...control} type="search" bind:value={search} data-autofocus autocomplete="off" />
			{/snippet}
		</Field>
		<ul class="flex max-h-80 flex-col overflow-y-auto">
			{#each shown as person (person.id)}
				<li>
					<CheckboxRow
						class="px-0.5 py-1.5"
						bind:checked={() => chosen.includes(person.id), (on) => toggle(person.id, on === true)}
					>
						<span class="min-w-0 grow">
							<span class="block truncate font-medium">
								{person.name || person.email || 'Invited user'}
							</span>
							{#if person.name && person.email}
								<Caption verbatim as="span" class="block truncate">
									{person.email}
								</Caption>
							{/if}
						</span>
						<span class="text-muted-foreground">{person.roles.join(', ')}</span>
					</CheckboxRow>
				</li>
			{/each}
		</ul>
		{#if shown.length === 0}
			<p class="text-muted-foreground">
				{people.length === 0 ? 'Everyone is already in this group.' : 'Nobody matches.'}
			</p>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="members-form" disabled={chosen.length === 0}>
			Add {chosen.length === 0 ? 'members' : count(chosen.length, 'member')}
		</Button>
	{/snippet}
</Dialog>
