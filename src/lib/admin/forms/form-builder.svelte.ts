import { tick } from 'svelte';
import { toast } from 'svelte-sonner';
import { labelOf } from '../../blueprint-draft.ts';
import {
	parseRecipients,
	type FormField,
	type FormFieldType,
	type FormSettings,
} from '../../form-fields.ts';
import { same } from '../../merge.ts';
import type { FormView, Shortened } from '../../server/forms/forms-types.ts';
import { api, type ApiResult } from '../api.ts';
import {
	dependents,
	duplicateField,
	emitFields,
	loadFields,
	moveField,
	newField,
	patchField,
	retype,
	setLabel,
} from './form-edit.ts';

interface FormError {
	/** Id of the field. Undefined for the form itself. */
	id: string | undefined;
	setting: string;
	message: string;
}

/** The one draft of the title, the handle, the fields and the settings. Nothing is saved by itself. */
export class FormBuilder {
	view = $state.raw() as FormView;
	title = $state('');
	handle = $state('');
	fields = $state.raw<FormField[]>([]);
	/** Undefined without the right to manage the form. */
	settings = $state.raw<FormSettings>();
	/** As it was typed. The settings get the addresses in it. */
	recipients = $state('');
	/** Id of the open field: it stays open when it moves. */
	selected = $state<string>();
	moving = $state.raw<{ id: string; before: string | undefined; byKeyboard: boolean }>();
	errors = $state.raw<FormError[]>([]);
	saving = $state(false);
	/** Somebody else saved the form, or it is gone. */
	conflict = $state(false);
	/** What the new periods would delete. The person has to agree first. */
	shortened = $state.raw<Shortened>();
	failure = $state.raw<Extract<ApiResult<unknown>, { ok: false }>>();

	readonly draft = $derived({
		title: this.title,
		handle: this.handle,
		fields: emitFields(this.fields),
		settings: this.settings && {
			...this.settings,
			notifications: {
				...this.settings.notifications,
				recipients: parseRecipients(this.recipients),
			},
		},
	});
	readonly dirty = $derived(
		!same(this.draft, {
			title: this.view.title,
			handle: this.view.handle,
			fields: this.view.fields,
			settings: this.view.settings,
		}),
	);
	readonly mayEdit = $derived(this.view.mayManage);
	readonly index = $derived(this.fields.findIndex(({ id }) => id === this.selected));
	readonly field = $derived(this.fields[this.index]);

	constructor(view: FormView) {
		this.view = view;
		this.discard();
	}
	discard() {
		const { title, handle, fields, settings } = this.view;
		this.title = title;
		this.handle = handle;
		this.fields = loadFields(fields);
		this.selected = this.fields.some(({ id }) => id === this.selected)
			? this.selected
			: this.fields[0]?.id;
		this.moving = undefined;
		this.settings = settings;
		this.recipients = settings?.notifications.recipients.join(', ') ?? '';
		this.shortened = undefined;
		this.errors = [];
		this.failure = undefined;
	}

	errorOf(id: string | undefined, setting: string): string | undefined {
		return this.errors.find(
			(error) =>
				error.id === id && (error.setting === setting || error.setting.startsWith(`${setting}.`)),
		)?.message;
	}
	hasError = (id: string) => this.errors.some((error) => error.id === id);
	/** A mistake that was just corrected. */
	forget(id: string | undefined, settings: string[]) {
		this.errors = this.errors.filter(
			(error) => error.id !== id || !settings.includes(error.setting.split('.')[0]!),
		);
	}
	/** Changes one part of the settings, such as `spam`. */
	set<Part extends keyof FormSettings>(part: Part, patch: Partial<FormSettings[Part]>) {
		if (!this.settings) return;
		this.settings = { ...this.settings, [part]: { ...this.settings[part], ...patch } };
		const names = Object.keys(patch).map((name) => `settings.${part}.${name}`);
		// Without letters there is nothing to say about the other settings of them.
		const isOff = part === 'notifications' && 'enabled' in patch;
		this.errors = this.errors.filter(
			({ setting }) =>
				!names.some((name) => setting === name || setting.startsWith(`${name}.`)) &&
				!(isOff && setting.startsWith('settings.notifications.')),
		);
	}
	/** Of the settings, such as `spam.per_minute`. */
	settingError = (name: string) => this.errorOf(undefined, `settings.${name}`);
	/** Letters were just turned on, and there is nothing to send them with. */
	readonly mailOff = $derived(!!this.settings?.notifications.enabled && !this.view.sendsEmail);
	readonly emailFields = $derived(this.fields.filter(({ type }) => type === 'email'));

	async focus(id: string) {
		await tick();
		document.getElementById(id)?.focus();
	}

	add(type: FormFieldType) {
		const field = newField(type, this.fields);
		this.fields = [...this.fields, field];
		this.selected = field.id;
	}
	patch(id: string, patch: Partial<FormField>) {
		this.fields = patchField(this.fields, id, patch);
		this.forget(id, Object.keys(patch));
	}
	label(id: string, label: string) {
		const isSaved = this.view.fields.some((field) => field.id === id);
		this.fields = setLabel(this.fields, id, label, isSaved);
		this.forget(id, ['label', 'handle']);
	}
	retype(id: string, type: FormFieldType) {
		this.fields = retype(this.fields, id, type);
		this.errors = this.errors.filter((error) => error.id !== id);
	}
	duplicate(id: string) {
		const copy = duplicateField(this.fields, id);
		this.fields = copy.fields;
		this.selected = copy.id;
		void this.focus('setting-label');
	}
	/** Why the field cannot be removed now. */
	removeProblem(id: string): string | undefined {
		const others = dependents(this.fields, id);
		if (others.length > 0) return `Conditions of ${others.join(', ')} use it.`;
		const { enabled, reply_to } = this.settings?.notifications ?? {};
		return enabled && reply_to === id
			? 'Replies to emails go to it. Choose another field in Settings, or turn emails off.'
			: undefined;
	}
	remove(id: string) {
		const index = this.fields.findIndex((one) => one.id === id);
		const field = this.fields[index];
		if (!field || this.removeProblem(id)) return;
		this.fields = this.fields.toSpliced(index, 1);
		const next = this.fields[index] ?? this.fields[index - 1];
		this.selected = next?.id;
		void this.focus(next ? `card-${next.id}` : 'add-field');
		toast(`${labelOf(field)} removed`, {
			description: 'Earlier answers keep it.',
			action: {
				label: 'Undo',
				onClick: () => {
					if (this.fields.some((one) => one.id === id)) return;
					this.fields = this.fields.toSpliced(Math.min(index, this.fields.length), 0, field);
					this.selected = id;
				},
			},
		});
	}

	pick(id: string, byKeyboard: boolean) {
		const index = this.fields.findIndex((one) => one.id === id);
		this.moving = { id, before: this.fields[index + 1]?.id, byKeyboard };
	}
	aim(before: string | undefined) {
		if (this.moving && before !== this.moving.id) this.moving = { ...this.moving, before };
	}
	step(by: 1 | -1) {
		const { moving } = this;
		if (!moving) return;
		const places = [
			...this.fields.filter(({ id }) => id !== moving.id).map(({ id }) => id),
			undefined,
		];
		const next = places.indexOf(moving.before) + by;
		if (next >= 0 && next < places.length) this.aim(places[next]);
	}
	drop() {
		if (!this.moving) return;
		this.fields = moveField(this.fields, this.moving.id, this.moving.before);
		this.moving = undefined;
	}
	cancelMove = () => (this.moving = undefined);
	nameOf = (id: string | undefined) => {
		const field = this.fields.find((one) => one.id === id);
		return field ? labelOf(field) : '';
	};
	/** For people who do not see the mark. */
	readonly spoken = $derived.by(() => {
		if (!this.moving?.byKeyboard) return '';
		const { id, before } = this.moving;
		const place = before ? `before ${this.nameOf(before)}` : 'last';
		return `${this.nameOf(id)}: ${place}. Arrows move, Enter drops, Escape cancels.`;
	});

	/** Mistakes of the server by the ids of the fields it got. */
	readErrors(errors: { handle: string; message: string }[], sent: readonly FormField[]) {
		this.errors = errors.map(({ handle, message }) => {
			const [area, index, ...setting] = handle.split('.');
			return area === 'fields' && setting.length > 0
				? { id: sent[Number(index)]?.id, setting: setting.join('.'), message }
				: { id: undefined, setting: handle, message };
		});
	}
	/** Where the first mistake is. */
	readonly errorTab = $derived.by(() => {
		const [first] = this.errors;
		return first && (first.setting.startsWith('settings.') ? 'settings' : 'fields');
	});
	focusError() {
		const [first] = this.errors;
		if (!first) return;
		if (first.id === undefined) {
			const [, area, name] = first.setting.split('.');
			return void this.focus(area ? `form-${area}-${name}` : `form-${first.setting}`);
		}
		this.selected = first.id;
		void this.focus(`setting-${first.setting.split('.')[0]}`);
	}

	/**
	 * True when the draft is what the server has now. `deletes`: how many submissions the person
	 * agreed to delete.
	 */
	async save(deletes?: number): Promise<boolean> {
		if (!this.mayEdit || this.saving || this.conflict) return false;
		if (!this.dirty) return true;
		this.saving = true;
		this.failure = undefined;
		const { draft, view } = this;
		const { recipients } = this;
		const result = await api('PUT', `forms/${view.handle}`, {
			...draft,
			seen: view.seen,
			deletes,
		});
		this.saving = false;
		if (result.ok) {
			// What was typed meanwhile stays, and is not saved yet.
			if (this.title === draft.title) this.title = result.data.title;
			this.view = result.data;
			// An address that was there twice is gone.
			if (this.recipients === recipients) {
				this.recipients = result.data.settings?.notifications.recipients.join(', ') ?? '';
			}
			if (same(this.draft.settings, draft.settings)) this.settings = result.data.settings;
			this.errors = [];
			toast.success('Form saved');
			return true;
		}
		const { error, shortened } = (result.details ?? {}) as {
			error?: string;
			shortened?: Shortened;
		};
		if (error === 'deletes') this.shortened = shortened;
		else if (result.status === 409 || result.status === 404) this.conflict = true;
		else {
			this.failure = result;
			this.readErrors(result.errors, draft.fields);
		}
		return false;
	}
}
