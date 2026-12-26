import Braces from '@lucide/svelte/icons/braces';
import Calendar from '@lucide/svelte/icons/calendar';
import CalendarClock from '@lucide/svelte/icons/calendar-clock';
import CircleDot from '@lucide/svelte/icons/circle-dot';
import CircleQuestionMark from '@lucide/svelte/icons/circle-question-mark';
import Clock from '@lucide/svelte/icons/clock';
import Code from '@lucide/svelte/icons/code';
import ClipboardList from '@lucide/svelte/icons/clipboard-list';
import Folder from '@lucide/svelte/icons/folder';
import Hash from '@lucide/svelte/icons/hash';
import Image from '@lucide/svelte/icons/image';
import Info from '@lucide/svelte/icons/info';
import Layers from '@lucide/svelte/icons/layers';
import LayoutList from '@lucide/svelte/icons/layout-list';
import LayoutTemplate from '@lucide/svelte/icons/layout-template';
import Link from '@lucide/svelte/icons/link';
import List from '@lucide/svelte/icons/list';
import ListChecks from '@lucide/svelte/icons/list-checks';
import Menu from '@lucide/svelte/icons/menu';
import Minus from '@lucide/svelte/icons/minus';
import Palette from '@lucide/svelte/icons/palette';
import Pilcrow from '@lucide/svelte/icons/pilcrow';
import SquareChevronDown from '@lucide/svelte/icons/square-chevron-down';
import Tag from '@lucide/svelte/icons/tag';
import TextAlignStart from '@lucide/svelte/icons/text-align-start';
import ToggleLeft from '@lucide/svelte/icons/toggle-left';
import Type from '@lucide/svelte/icons/type';
import Users from '@lucide/svelte/icons/users';
import type { FieldType } from '../../field-types.ts';

const icons: Record<FieldType, typeof Type> = {
	text: Type,
	textarea: TextAlignStart,
	rich_text: Pilcrow,
	number: Hash,
	toggle: ToggleLeft,
	select: SquareChevronDown,
	radio: CircleDot,
	checkboxes: ListChecks,
	date: Calendar,
	time: Clock,
	datetime: CalendarClock,
	assets: Image,
	link: Link,
	entries: Layers,
	taxonomy: Tag,
	users: Users,
	forms: ClipboardList,
	group: Folder,
	repeater: List,
	menu: Menu,
	collection: LayoutList,
	collection_terms: Tag,
	visual_editor: LayoutTemplate,
	color: Palette,
	code: Code,
	json: Braces,
	instructions: Info,
	divider: Minus,
};

export const iconOf = (type: string) =>
	Object.hasOwn(icons, type) ? icons[type as FieldType] : CircleQuestionMark;
