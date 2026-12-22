import { theme } from '../../theme';

export function renderHomePage(): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Stockroom</title>
<style>
${theme}
body { margin: 0; padding: var(--space-lg); color: var(--color-text); background: var(--color-background); font-family: Arial, sans-serif; }
</style>
</head>
<body>
<h1>Stockroom</h1>
<p>Welcome to the storefront</p>
</body>
</html>`;
}
