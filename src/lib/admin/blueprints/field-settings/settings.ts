import type { Card } from '../blueprint-edit.ts';
import type { Builder } from '../builder.svelte.ts';

/** What the settings of every field type get. */
export interface SettingsProps {
	builder: Builder;
	card: Card;
	/** Gives a fieldset to an empty group. */
	oninsert: (key: string) => void;
}

export interface Option {
	value: string;
	label: string;
}

/** Reading and writing the settings of the field of the card. The props are read on each call. */
export function settingsOf(props: () => Pick<SettingsProps, 'builder' | 'card'>) {
	const set = (name: string, value: unknown) => {
		const { builder, card } = props();
		builder.patch(card.key, { [name]: value });
	};
	const listOf = (name: string) => {
		const list = props().card.field[name];
		return Array.isArray(list) ? (list as string[]) : undefined;
	};
	return {
		set,
		listOf,
		text: (name: string) => {
			const value = props().card.field[name];
			return value === undefined ? '' : String(value);
		},
		number: (name: string) => {
			const value = props().card.field[name];
			return typeof value === 'number' ? value : '';
		},
		errorOf: (name: string) => props().builder.errorOf(props().card.field.handle, name),
		/** All of them is the same as none written. */
		toggleIn(name: string, all: readonly string[], item: string, on: boolean) {
			const now = listOf(name) ?? [...all];
			const next = all.filter((one) => (one === item ? on : now.includes(one)));
			set(name, next.length === all.length ? undefined : next);
		},
	};
}

export const toOptions = (items: { handle: string; title: string }[]): Option[] =>
	items.map(({ handle, title }) => ({ value: handle, label: title }));

export const words = (name: string) => {
	const plain = name.replaceAll('_', ' ');
	return plain.charAt(0).toUpperCase() + plain.slice(1);
};
