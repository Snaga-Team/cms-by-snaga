<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { UserEntries, UserView } from '../../server/access/users-types.ts';
	import { api } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	interface Person {
		id: string;
		name: string;
		roles: { title: string }[];
	}
	interface Props {
		/** The signed-in person: after some actions there is no session to go on with. */
		me: string;
		/** `view` is the account after the action. Undefined: it was deleted. */
		ondone: (view: UserView | undefined) => void;
	}
	let { me, ondone }: Props = $props();

	type Action = 'end-sessions' | 'disable' | 'enable';
	let person = $state.raw<Person>({ id: '', name: '', roles: [] });
	let action = $state<Action>('enable');
	let confirming = $state(false);
	let deleting = $state(false);
	let entries = $state.raw<UserEntries>();
	let newAuthor = $state('');
	let error = $state('');
	let message = $state('');
	let busy = $state(false);

	const texts = $derived(
		{
			'end-sessions': {
				title: `Sign ${person.name} out everywhere?`,
				description: `${person.name} will need to sign in again on every device. Saved drafts stay available.`,
				confirm: 'Sign out',
				done: 'All sessions ended',
			},
			disable: {
				title: `Disable ${person.name}?`,
				description: `${person.name} will be signed out and cannot sign in. Their content stays.`,
				confirm: 'Disable account',
				done: 'Account disabled',
			},
			enable: {
				title: `Enable ${person.name}?`,
				description: `${person.name} can sign in again with the role ${
					person.roles.map(({ title }) => title).join(', ') || '—'
				}. Check that it still fits.`,
				confirm: 'Enable account',
				done: 'Account enabled',
			},
		}[action],
	);

	export function ask(who: Person, what: Action) {
		person = who;
		action = what;
		confirming = true;
	}

	export async function askDelete(who: Person) {
		person = who;
		const result = await api('GET', `users/${who.id}/entries`);
		if (!result.ok) {
			toast.error('The user cannot be deleted now', { description: result.message });
			return;
		}
		entries = result.data;
		newAuthor = error = message = '';
		deleting = true;
	}

	async function run() {
		const result = await api('POST', `users/${person.id}/${action}`);
		if (!result.ok) {
			toast.error('Nothing was changed', { description: result.message });
			return;
		}
		if (person.id === me) {
			location.assign('/admin/login');
			return;
		}
		toast.success(texts.done);
		ondone(result.data);
	}

	async function remove(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		message = '';
		error = entries?.entries && !newAuthor ? 'Choose who gets the entries' : '';
		if (!error) {
			busy = true;
			const result = await api('DELETE', `users/${person.id}`, newAuthor ? { newAuthor } : {});
			busy = false;
			if (result.ok) {
				deleting = false;
				toast.success(`${person.name} deleted`);
				ondone(undefined);
				return;
			}
			error = result.errors[0]?.message ?? '';
			message = error ? '' : result.message;
			// Somebody could have saved an entry or left since the dialog was opened.
			const fresh = await api('GET', `users/${person.id}/entries`);
			if (fresh.ok) entries = fresh.data;
		}
		if (error) document.getElementById('new-author')?.focus();
	}
</script>

<AlertDialog
	bind:open={confirming}
	destructive={action !== 'enable'}
	title={texts.title}
	description={texts.description}
	confirm={texts.confirm}
	onconfirm={run}
/>

{#if entries}
	<Dialog
		bind:open={deleting}
		title="Delete {person.name}?"
		description="The account cannot be restored. You can invite this person again."
	>
		<form id="delete-user" class="flex flex-col gap-6" onsubmit={remove} novalidate>
			{#if message}<Alert>{message}</Alert>{/if}
			<p class="flex justify-between gap-4 border-b pb-3">
				<span>Entries by {person.name}</span>
				<span class="text-muted-foreground">{entries.entries}</span>
			</p>
			{#if entries.entries > 0}
				<Field
					id="new-author"
					label="New author"
					{error}
					hint="Gets these entries with their drafts and translations."
				>
					{#snippet children(control)}
						<Select
							{...control}
							bind:value={newAuthor}
							options={entries!.authors.map(({ id, label }) => ({ value: id, label }))}
							placeholder="Choose a person"
						/>
					{/snippet}
				</Field>
			{/if}
		</form>
		{#snippet footer()}
			<Button variant="outline" data-autofocus onclick={() => (deleting = false)}>Cancel</Button>
			<Button variant="destructive" type="submit" form="delete-user" disabled={busy}>
				Delete user
			</Button>
		{/snippet}
	</Dialog>
{/if}
