export class Halt {
	readonly block: string;

	constructor(block: string) {
		this.block = block;
	}
}

type StopDetails = { fragments?: string[]; failed?: string | null };

export class Stop {
	readonly reason: string;
	readonly end: string;
	readonly fragments: string[];
	readonly failed: string | null;

	constructor(reason: string, end: string, { fragments = [], failed = null }: StopDetails = {}) {
		this.reason = reason;
		this.end = end;
		this.fragments = fragments;
		this.failed = failed;
	}
}
