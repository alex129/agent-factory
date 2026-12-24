import { isMap, isNode, isScalar } from 'yaml';

export function idOf(node: unknown) {
	return isMap(node) ? node.get('id') : undefined;
}

export function keyNameOf(key: unknown) {
	return String(isScalar(key) ? key.value : key);
}

export function plainValueOf(node: unknown) {
	return isNode(node) ? node.toJSON() : undefined;
}
