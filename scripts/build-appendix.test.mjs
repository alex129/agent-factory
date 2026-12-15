import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { renderClaudeInstructionsAppendix } from "./build.mjs";

const binding = {
	product: { name: "Acme", description: "Acme builds anvils" },
};

describe("renderClaudeInstructionsAppendix", () => {
	test("should render the English mandatory leader role section when the appendix is built", () => {
		const output = renderClaudeInstructionsAppendix(binding);
		assert.deepEqual(
			[
				output.includes("## Mandatory role: leader"),
				output.includes(
					"In this repository you always act as the `leader` agent.",
				),
			],
			[true, true],
		);
	});

	test("should not contain the Spanish role text when the appendix is built", () => {
		const output = renderClaudeInstructionsAppendix(binding);
		assert.deepEqual(
			[output.includes("Rol obligatorio"), output.includes("actúas")],
			[false, false],
		);
	});

	test("should not contain Spanish characters when the appendix is built", () => {
		assert.equal(
			/[áéíóúñ¿¡]/.test(renderClaudeInstructionsAppendix(binding)),
			false,
		);
	});

	test("should keep the CLAUDE.md title and the product line when the appendix is built", () => {
		const output = renderClaudeInstructionsAppendix(binding);
		assert.deepEqual(
			[output.startsWith("# CLAUDE.md\n"), output.includes("Acme")],
			[true, true],
		);
	});
});
