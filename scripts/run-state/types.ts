export type Clock = { cwd: string; now: () => Date };

export type CommandContext = Clock & { input?: string };

export type CommandResult = { code: number; stdout: string; stderr: string };
