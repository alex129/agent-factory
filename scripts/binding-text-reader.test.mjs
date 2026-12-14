import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import * as bindingTextReader from './binding-text-reader.mjs';

describe('binding-text-reader exports', () => {
	test('should export the readers the OTel receiver and the receiver health check still use', () => {
		assert.equal(typeof bindingTextReader.BindingShapeError, 'function');
		assert.equal(typeof bindingTextReader.mappingScalars, 'function');
		assert.equal(bindingTextReader.PROJECT_BINDING_FILE, 'harness/project.yaml');
	});

	test('should not export the list readers only the removed OpenSpec binding keys used', () => {
		assert.deepEqual(
			['mappingScalarList', 'sequenceItemScalarLists'].filter((name) => name in bindingTextReader),
			[],
		);
	});
});
