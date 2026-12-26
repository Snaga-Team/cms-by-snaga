<script lang="ts">
	import { onMount } from 'svelte';
	import type { StyleUsage } from '../../server/styles/style-impact.ts';
	import { variableGroups, type FontValue, type VariableGroup } from '../../theme.ts';
	import { api, type FieldError } from '../api.ts';
	import { count } from '../format.ts';
	import { handleFrom } from '../handle-from.ts';
	import type { AskedVariable, SharedStyles } from './shared-styles.svelte.ts';
	import { typeSample } from './type-sample.ts';
	import { showCss } from './style-values.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import LeaseAlerts from '../templates/LeaseAlerts.svelte';
	import FontFiles from './FontFiles.svelte';
	import ReviewStyle from './ReviewStyle.svelte';
	import StyleUses from './StyleUses.svelte';
	import { initially } from '../initially.ts';

	/** A variable for the light and the dark mode of the site. The parent makes a new one for each. */
	interface Props {
		shared: SharedStyles;
		asked: AskedVariable;
		/** Where the dialog stands, so that it does not cover the page of the site. */
		inside?: HTMLElement | undefined;
	}
	let { shared, asked, inside }: Props = $props();

	let made = $state(initially(() => asked.handle));
	const isNew = initially(() => asked.handle === undefined);
	const mayManage = $derived(shared.library?.mayManage === true);
	const edit = $derived(shared.variable);
	const now = $derived(made === undefined ? undefined : shared.variables.get(made));
	let draft = $state({
		title: '',
		group: initially(() => asked.group) ?? ('colors' as VariableGroup),
		value: initially(() => asked.value) ?? '',
		dark: '',
		font: undefined as FontValue | undefined,
	});
	const shown = $derived(
		now
			? {
					title: now.title,
					group: now.group,
					value: now.font ? '' : (now.value ?? ''),
					dark: now.dark ?? '',
				}
			: draft,
	);
	/** Files in place of a value. Only for typography, where the site expects a family. */
	const font = $derived(now ? now.font : draft.group === 'typography' ? draft.font : undefined);
	const mayBeFont = $derived(
		shown.group === 'typography' &&
			(!now?.developer || typeSample(now.developer.value).property === 'font-family'),
	);
	const noun = $derived(variableGroups.find(({ handle }) => handle === shown.group)!.noun);
	const isDeveloper = $derived(now?.developer !== undefined);
	const readonly = $derived(!mayManage || (!isNew && !edit?.mayEdit));

	let usage = $state.raw<StyleUsage>();
	let showsUses = $state(false);
	let reviewing = $state(false);
	let deleting = $state(false);
	let busy = $state(false);
	let failed = $state.raw<FieldError[]>([]);
	const errors = $derived(edit?.errors.length ? edit.errors : failed);
	const errorOf = (name: string) => errors.find(({ handle }) => handle === name)?.message;
	const otherErrors = $derived(
		errors.filter(
			({ handle }) =>
				!['title', 'group', 'value', 'dark'].includes(handle) && !handle.startsWith('font'),
		),
	);

	async function open(handle: string) {
		const result = await shared.start('variables', handle);
		if (!result) return false;
		if (shared.asked !== asked) {
			result.close();
			return false;
		}
		shared.variable = result;
		return true;
	}
	onMount(() => {
		if (asked.handle === undefined) return;
		if (mayManage) void open(asked.handle);
		void api('GET', `styles/variables/${asked.handle}/usage`).then((result) => {
			if (result.ok) usage = result.data;
		});
	});

	function set(changes: Partial<typeof draft>) {
		if (!now || !edit) {
			Object.assign(draft, changes);
			failed = [];
			return;
		}
		const { title, group, value, dark } = { ...shown, ...changes };
		// Only typography has fonts, so another group asks for a value.
		const values =
			now.font && group === 'typography'
				? { font: now.font }
				: { value, ...(dark !== '' && { dark }) };
		edit.change(isDeveloper ? values : { title, group, ...values });
	}
	function setFont(next: FontValue | undefined) {
		if (!now || !edit) {
			draft.font = next;
			failed = [];
			return;
		}
		// Back to a value: the one of the code, or what still has to be typed.
		const values = next ? { font: next } : isDeveloper ? {} : { value: '' };
		edit.change(isDeveloper ? values : { title: now.title, group: now.group, ...values });
	}
	async function save(event: Event) {
		event.preventDefault();
		if (busy || readonly) return;
		if (!isNew) {
			if (edit?.dirty || now?.seen.draft) reviewing = true;
			return;
		}
		const { title, group, value, dark } = draft;
		const chosen = group === 'typography' ? draft.font : undefined;
		if (title.trim() === '' || (chosen ? chosen.files.length === 0 : value.trim() === '')) {
			failed = [
				...(title.trim() === '' ? [{ handle: 'title', message: 'Give it a name' }] : []),
				...(chosen?.files.length === 0
					? [{ handle: 'font', message: 'Choose at least one file' }]
					: []),
				...(!chosen && value.trim() === ''
					? [{ handle: 'value', message: 'Give it a value' }]
					: []),
			];
			return;
		}
		busy = true;
		const handle = shared.freeHandle('variables', handleFrom(title));
		const result = await shared.create('variables', handle, {
			title,
			group,
			...(chosen ? { font: chosen } : { value, ...(dark.trim() !== '' && { dark }) }),
		});
		if (result.ok) {
			asked.onmade?.(handle);
			made = handle;
			if (await open(handle)) reviewing = true;
			else close();
		} else
			failed = result.errors.length > 0 ? result.errors : [{ handle: '', message: result.message }];
		busy = false;
	}
	/** What was only typed goes away with the dialog. */
	function close() {
		if (edit?.dirty) edit.revert();
		shared.leaveVariable();
	}
	const isUsed = $derived(!!usage && usage.elements + usage.styles.length + usage.hidden > 0);
	const hex = (text: string) => (/^#[0-9a-f]{6}$/i.test(showCss(text)) ? text : '#000000');
</script>

{#snippet valueField(name: 'value' | 'dark', label: string, hint: string)}
	<Field id="variable-{name}" {label} {hint} error={errorOf(name)}>
		{#snippet children(control)}
			<div class="flex gap-2">
				{#if shown.group === 'colors'}
					<input
						type="color"
						aria-label="{label}, picker"
						value={hex(shown[name] || shown.value)}
						disabled={readonly}
						onchange={(event) => set({ [name]: event.currentTarget.value })}
						class="h-8 w-8 shrink-0 cursor-pointer border border-input bg-background p-0.5 disabled:cursor-default"
					/>
				{/if}
				<Input
					{...control}
					{readonly}
					autocomplete="off"
					spellcheck={false}
					placeholder={name === 'dark' ? shown.value : undefined}
					bind:value={() => shown[name], (next) => set({ [name]: String(next) })}
				/>
			</div>
		{/snippet}
	</Field>
{/snippet}

{#if reviewing && edit}
	<ReviewStyle
		{edit}
		{inside}
		onclose={(isDone) => {
			reviewing = false;
			// A new one is saved already, so there is nothing to go back to.
			if (isDone || isNew) close();
		}}
	/>
{:else}
	<Dialog
		{inside}
		bind:open={() => true, (next) => !next && !busy && close()}
		title={isNew ? 'New variable' : `${mayManage ? 'Edit' : 'View'} ${noun} variable`}
	>
		<form id="edit-variable" class="flex flex-col gap-4" onsubmit={save}>
			{#if edit}
				<div class="-mb-6 empty:hidden">
					<LeaseAlerts lease={edit.lease} form={edit} thing="variable" />
				</div>
				{#if edit.isBehind}
					<Alert variant="warning" title="Someone has saved another version">
						<div class="mt-2 flex flex-wrap gap-2">
							<Button size="sm" onclick={() => edit.settle('theirs')}>Use theirs</Button>
							<Button size="sm" variant="outline" onclick={() => edit.settle('mine')}>
								Keep mine
							</Button>
						</div>
					</Alert>
				{/if}
			{/if}
			{#each otherErrors as { message } (message)}<Alert>{message}</Alert>{/each}
			<Field
				id="variable-title"
				label="Name"
				error={errorOf('title')}
				{...isDeveloper ? { hint: 'Named in the code of the site.' } : {}}
			>
				{#snippet children(control)}
					<Input
						{...control}
						data-autofocus
						readonly={readonly || isDeveloper}
						maxlength={100}
						autocomplete="off"
						bind:value={() => shown.title, (title) => set({ title: String(title) })}
					/>
				{/snippet}
			</Field>
			{#if isNew && !asked.group}
				<Field id="variable-group" label="Kind" error={errorOf('group')}>
					{#snippet children(control)}
						<Select
							{...control}
							value={shown.group}
							options={variableGroups.map(({ handle, label }) => ({ value: handle, label }))}
							onchange={(group) => set({ group: group as VariableGroup })}
						/>
					{/snippet}
				</Field>
			{/if}
			{#if mayBeFont || font}
				<Field id="variable-source" label="What it holds">
					{#snippet children(control)}
						<Select
							{...control}
							value={font ? 'files' : 'value'}
							disabled={readonly}
							options={[
								{ value: 'value', label: 'A CSS value' },
								{ value: 'files', label: 'A font from Assets' },
							]}
							onchange={(next) =>
								setFont(next === 'files' ? { files: [], fallback: 'sans-serif' } : undefined)}
						/>
					{/snippet}
				</Field>
			{/if}
			{#if font}
				<FontFiles
					{font}
					files={shared.files}
					seesLibrary={shared.library?.seesLibrary === true}
					{readonly}
					{errors}
					onfiles={shared.learnFiles}
					onset={setFont}
				/>
			{:else}
				{@render valueField('value', 'Light', '')}
				{@render valueField('dark', 'Dark', 'Empty: the same as Light.')}
			{/if}
			{#if now?.developer && (edit?.data.value !== undefined || edit?.data.font)}
				<p class="text-muted-foreground">
					In the code of the site: {now.developer.value}{now.developer.dark
						? ` / ${now.developer.dark}`
						: ''}.
				</p>
			{/if}
			{#if usage}
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p>
						{isUsed
							? `Used by ${count(usage.elements, 'element')} and ${count(usage.styles.length, 'shared style')}`
							: 'No saved element and no shared style has it'}
					</p>
					{#if isUsed}
						<Button
							variant="outline"
							size="sm"
							aria-expanded={showsUses}
							onclick={() => (showsUses = !showsUses)}
						>
							{showsUses ? 'Hide' : 'Review'} usages
						</Button>
					{/if}
				</div>
				{#if showsUses}<StyleUses {usage} />{/if}
			{/if}
			{#if !isNew && !readonly && edit}
				<div class="flex flex-wrap gap-2 empty:hidden">
					{#if isDeveloper && (edit.data.value !== undefined || edit.data.font)}
						<Button variant="outline" size="sm" onclick={() => edit.change({})}>
							Reset to the code
						</Button>
					{/if}
					{#if now?.seen.draft && (isDeveloper || now.seen.live)}
						<Button variant="outline" size="sm" onclick={() => void edit.remove('draft')}>
							Discard draft
						</Button>
					{/if}
					{#if !isDeveloper && usage && !isUsed}
						<Button
							variant="outline"
							size="sm"
							class="text-danger-text"
							onclick={() => (deleting = true)}
						>
							Delete variable
						</Button>
					{/if}
				</div>
			{/if}
		</form>
		{#snippet footer()}
			<Button variant="outline" disabled={busy} onclick={close}>
				{mayManage ? 'Cancel' : 'Close'}
			</Button>
			{#if mayManage}
				<Button
					type="submit"
					form="edit-variable"
					disabled={busy ||
						readonly ||
						edit?.isBehind ||
						(!isNew && !edit?.dirty && !now?.seen.draft)}
				>
					Save variable
				</Button>
			{/if}
		{/snippet}
	</Dialog>
{/if}
<AlertDialog
	bind:open={deleting}
	destructive
	title="Delete {shown.title}?"
	description="Nothing uses it. After this only Git can bring it back."
	confirm="Delete variable"
	onconfirm={() => void edit?.remove('all').then((isDone) => isDone && shared.leaveVariable())}
/>
