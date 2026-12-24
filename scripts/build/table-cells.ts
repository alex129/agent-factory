export const EMPTY_CELL = '—';

export const SECURITY_LENS_ON = 'yes';

export const CELL_ITEM_SEPARATOR = ' · ';

export function codeList(values: string[], separator = ', ') {
	return values.map((value) => `\`${value}\``).join(separator);
}

export function codeCell(values: string[]) {
	return values.length === 0 ? EMPTY_CELL : codeList(values, CELL_ITEM_SEPARATOR);
}

export function yesNo(value: boolean) {
	return value ? 'yes' : 'no';
}
