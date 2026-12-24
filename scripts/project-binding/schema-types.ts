export type SchemaType = 'string' | 'number' | 'boolean' | 'object' | 'list' | 'map' | 'rule-app-rank';

export type Schema = {
	type: SchemaType;
	fields?: Record<string, Schema>;
	of?: Schema;
	idKey?: string;
	strict?: boolean;
	optional?: boolean;
	nonEmpty?: boolean;
	uniqueIds?: boolean;
	variant?: (value: Record<string, unknown>) => Record<string, Schema>;
};

export const STRING: Schema = { type: 'string' };
export const NUMBER: Schema = { type: 'number' };
export const BOOLEAN: Schema = { type: 'boolean' };
export const OBJECT: Schema = { type: 'object' };
export const STRINGS: Schema = { type: 'list', of: STRING };
export const RULE_APP_RANK: Schema = { type: 'rule-app-rank' };

export function shape(fields: Record<string, Schema>): Schema {
	return { type: 'object', fields };
}

export function listOf(of: Schema, idKey?: string): Schema {
	return { type: 'list', of, idKey };
}

export function strictShape(fields: Record<string, Schema>): Schema {
	return { type: 'object', fields, strict: true };
}

export function optional(schema: Schema): Schema {
	return { ...schema, optional: true };
}
