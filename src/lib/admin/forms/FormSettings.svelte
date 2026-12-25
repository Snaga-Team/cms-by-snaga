<script lang="ts" module>
	/** Settings that show their mistake by themselves on this screen. */
	const controls = [
		'notifications.enabled',
		'notifications.recipients',
		'notifications.reply_to',
		'notifications.subject',
		'spam.per_minute',
	];
	export const hasControl = (setting: string) =>
		controls.some((name) => `${setting}.`.startsWith(`settings.${name}.`));
</script>

<script lang="ts">
	import { labelOf } from '../../blueprint-draft.ts';
	import { defaultSubject, periodBefore, periodsOf } from '../../form-fields.ts';
	import type { FormBuilder } from './form-builder.svelte.ts';
	import { count, formatDate } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import Select from '../ui/Select.svelte';
	import Switch from '../ui/Switch.svelte';

	let { builder }: { builder: FormBuilder } = $props();
	const settings = $derived(builder.settings!);
	const { notifications, spam, retention } = $derived(settings);

	const replyOptions = $derived(
		builder.emailFields.map((field) => ({
			value: field.id,
			label: `${labelOf(field)} · Submitted value`,
		})),
	);
	const replyName = $derived(
		replyOptions.some(({ value }) => value === notifications.reply_to)
			? notifications.reply_to!
			: '',
	);
	const replyError = $derived(
		builder.settingError('notifications.reply_to') ??
			(notifications.enabled && notifications.reply_to && !replyName
				? 'The field that got the replies is not here any more. Choose another one.'
				: undefined),
	);
	const monthOptions = [1, 3, 6, 12, 24];
	const spamOptions = [7, 30, 90];
	/** A period that was written by hand is one of the options too. */
	const withOwn = (options: readonly number[], own: number | undefined, unit: 'month' | 'day') =>
		[...new Set([...options, ...(own === undefined ? [] : [own])])]
			.sort((a, b) => a - b)
			.map((value) => ({ value: String(value), label: count(value, unit) }));

	const ageText = $derived.by(() => {
		const { oldest } = builder.view;
		if (!oldest) return undefined;
		if (!oldest.new && !oldest.spam) return 'There are no submissions yet.';
		const periods = periodsOf(settings);
		const dates = [
			oldest.new && periods.new && periodBefore({ months: -periods.new.months }, oldest.new),
			oldest.spam && periods.spam && periodBefore({ days: -periods.spam.days }, oldest.spam),
		].filter((date) => date instanceof Date);
		const texts = oldest.new ? [`Oldest submission: ${ageOf(oldest.new)}.`] : [];
		if (dates.length === 0) texts.push('Nothing is deleted by its age.');
		else {
			const next = new Date(Math.max(Date.now(), Math.min(...dates.map(Number))));
			texts.push(`The next deletion runs on ${formatDate(next.toISOString())}.`);
		}
		return texts.join(' ');
	});
	function ageOf(iso: string): string {
		const days = Math.floor((Date.now() - Date.parse(iso)) / (24 * 60 * 60 * 1000));
		if (days < 1) return 'today';
		return days < 60 ? count(days, 'day') : count(Math.floor(days / 30), 'month');
	}
	const heading = 'font-display text-2xl font-semibold';
	const row = 'flex items-center gap-3 font-medium';
	const pair = 'grid gap-4 md:grid-cols-2';
</script>

<Card padding={6} class="flex flex-col gap-5">
	<section aria-labelledby="settings-email" class="flex flex-col gap-4">
		<h2 id="settings-email" class={heading}>Email notifications</h2>
		<div class={row}>
			<Switch
				id="form-notifications-enabled"
				aria-describedby={builder.mailOff ? 'mail-off' : undefined}
				bind:checked={
					() => notifications.enabled, (enabled) => builder.set('notifications', { enabled })
				}
			/>
			<label for="form-notifications-enabled">Send an email for each new submission</label>
		</div>
		{#if builder.mailOff}
			<div id="mail-off">
				<Alert title="Mail unavailable">Ask your administrator to configure delivery.</Alert>
			</div>
			<Button
				class="self-start"
				onclick={() => {
					builder.set('notifications', { enabled: false });
					void builder.focus('form-notifications-enabled');
				}}
			>
				Keep email off
			</Button>
		{/if}
		<Field
			id="form-notifications-recipients"
			label="Recipients"
			hint="Several addresses are separated with commas."
			error={builder.settingError('notifications.recipients')}
		>
			{#snippet children(control)}
				<Input
					{...control}
					class="w-full"
					autocomplete="off"
					spellcheck="false"
					bind:value={
						() => builder.recipients,
						(text) => {
							builder.recipients = text;
							builder.set('notifications', { recipients: [] });
						}
					}
				/>
			{/snippet}
		</Field>
		<div class={pair}>
			<Field id="form-notifications-reply_to" label="Reply to" error={replyError}>
				{#snippet children(control)}
					<Select
						{...control}
						class="w-full"
						value={replyName}
						placeholder="No reply address"
						emptyLabel="No reply address"
						options={replyOptions}
						onchange={(id) => builder.set('notifications', { reply_to: id || undefined })}
					/>
				{/snippet}
			</Field>
			<Field
				id="form-notifications-subject"
				label="Subject"
				hint={'{form} is the title of the form, {number} is the number of the submission.'}
				error={builder.settingError('notifications.subject')}
			>
				{#snippet children(control)}
					<Input
						{...control}
						class="w-full"
						placeholder={defaultSubject}
						bind:value={
							() => notifications.subject ?? '',
							(subject) => builder.set('notifications', { subject: subject || undefined })
						}
					/>
				{/snippet}
			</Field>
		</div>
	</section>
	<hr class="border-border" />
	<section aria-labelledby="settings-spam" class="flex flex-col gap-4">
		<h2 id="settings-spam" class={heading}>Spam protection</h2>
		<div class={pair}>
			<div class={row}>
				<Switch
					id="form-spam-honeypot"
					bind:checked={() => spam.honeypot, (honeypot) => builder.set('spam', { honeypot })}
				/>
				<label for="form-spam-honeypot">Honeypot</label>
			</div>
			<div class={row}>
				<Switch
					id="form-spam-rate_limit"
					bind:checked={() => spam.rate_limit, (rate_limit) => builder.set('spam', { rate_limit })}
				/>
				<label for="form-spam-rate_limit">Rate limit</label>
			</div>
		</div>
		<div class={pair}>
			<Field
				id="form-spam-per_minute"
				label="Requests per minute"
				hint="From one sender."
				error={builder.settingError('spam.per_minute')}
			>
				{#snippet children(control)}
					<Input
						{...control}
						class="w-full"
						type="number"
						min="1"
						max="1000"
						disabled={!spam.rate_limit}
						bind:value={() => spam.per_minute, (per_minute) => builder.set('spam', { per_minute })}
					/>
				{/snippet}
			</Field>
		</div>
		<p class="font-medium">Flagged submissions are held for review. No notifications while held.</p>
	</section>
	<hr class="border-border" />
	<section aria-labelledby="settings-retention" class="flex flex-col gap-4">
		<h2 id="settings-retention" class={heading}>Data retention</h2>
		<div class={pair}>
			<Field id="form-retention-submissions_months" label="Delete submissions after">
				{#snippet children(control)}
					<Select
						{...control}
						class="w-full"
						value={String(retention.submissions_months ?? '')}
						placeholder="Never"
						emptyLabel="Never"
						options={withOwn(monthOptions, retention.submissions_months, 'month')}
						onchange={(value) =>
							builder.set('retention', { submissions_months: Number(value) || undefined })}
					/>
				{/snippet}
			</Field>
			<Field id="form-retention-spam_days" label="Delete spam after">
				{#snippet children(control)}
					<Select
						{...control}
						class="w-full"
						value={String(retention.spam_days ?? '')}
						placeholder="Never"
						emptyLabel="Never"
						options={withOwn(spamOptions, retention.spam_days, 'day')}
						onchange={(value) =>
							builder.set('retention', { spam_days: Number(value) || undefined })}
					/>
				{/snippet}
			</Field>
		</div>
		{#if ageText}<p class="font-medium">{ageText}</p>{/if}
	</section>
</Card>
