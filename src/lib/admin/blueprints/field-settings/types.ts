import type { Component } from 'svelte';
import type { FieldType } from '../../../field-types.ts';
import AssetsSettings from './AssetsSettings.svelte';
import CodeSettings from './CodeSettings.svelte';
import ColorSettings from './ColorSettings.svelte';
import EntriesSettings from './EntriesSettings.svelte';
import FieldOptions from './FieldOptions.svelte';
import FormsSettings from './FormsSettings.svelte';
import LinkSettings from './LinkSettings.svelte';
import NestedFieldSettings from './NestedFieldSettings.svelte';
import NumberSettings from './NumberSettings.svelte';
import RichTextSettings from './RichTextSettings.svelte';
import SelectSettings from './SelectSettings.svelte';
import type { SettingsProps } from './settings.ts';
import TaxonomySettings from './TaxonomySettings.svelte';
import TextareaSettings from './TextareaSettings.svelte';
import TimeSettings from './TimeSettings.svelte';
import ToggleSettings from './ToggleSettings.svelte';

type Settings = Component<SettingsProps>;

/** Settings that only some types have. A type that is not here has none. */
const byType: Partial<Record<FieldType, Settings>> = {
	textarea: TextareaSettings,
	rich_text: RichTextSettings,
	number: NumberSettings,
	toggle: ToggleSettings,
	select: SelectSettings,
	radio: FieldOptions,
	checkboxes: FieldOptions,
	time: TimeSettings,
	datetime: TimeSettings,
	assets: AssetsSettings,
	link: LinkSettings,
	entries: EntriesSettings,
	taxonomy: TaxonomySettings,
	forms: FormsSettings,
	group: NestedFieldSettings,
	repeater: NestedFieldSettings,
	code: CodeSettings,
	color: ColorSettings,
};

export const settingsFor = (type: string): Settings | undefined =>
	Object.hasOwn(byType, type) ? byType[type as FieldType] : undefined;

/** These show their own rows. Any other field shows the `options` that its file has. */
export const hasOwnRows = (type: string) =>
	['select', 'radio', 'checkboxes', 'color'].includes(type);
