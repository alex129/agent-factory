import type { ProjectBinding } from '../project-binding.ts';
import {
	bindingTextBlock,
	renderBatchStrategiesBlock,
	renderEnvironmentConfigBlock,
	renderEnvironmentPathsBlock,
	renderExploreEnvironmentsBlock,
	renderTestCommandsBlock,
	renderUiEnvironmentsBlock,
} from './environment-blocks.ts';
import { renderEnvironmentChecksBlock, renderTestKindsBlock } from './test-blocks.ts';

export const PROJECT_BLOCK_RENDERERS: Record<string, (binding: ProjectBinding) => string> = {
	'environment-checks': renderEnvironmentChecksBlock,
	'test-kinds': renderTestKindsBlock,
	'environment-config': renderEnvironmentConfigBlock,
	'batch-strategies': renderBatchStrategiesBlock,
	'test-commands': renderTestCommandsBlock,
	'report-summary-template': bindingTextBlock('reports.templates.summary'),
	'report-follow-up-template': bindingTextBlock('reports.templates.follow_up'),
	'report-doubt-template': bindingTextBlock('reports.templates.doubt'),
	'explore-environments': renderExploreEnvironmentsBlock,
	'environment-paths': renderEnvironmentPathsBlock,
	'ui-environments': renderUiEnvironmentsBlock,
	'ci-local-hook-coverage': bindingTextBlock('ci.templates.local_hook_coverage'),
};
