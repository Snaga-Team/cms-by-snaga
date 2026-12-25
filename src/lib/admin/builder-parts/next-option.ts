/** The option that “Add option” makes. Its value is free, and its label has the same number. */
export function nextOption(options: readonly { value: string }[]) {
	let number = options.length + 1;
	while (options.some(({ value }) => value === `option_${number}`)) number++;
	return { value: `option_${number}`, label: `Option ${number}` };
}
