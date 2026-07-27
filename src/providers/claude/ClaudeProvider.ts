import type * as vscode from 'vscode';

import { PixelAgentsViewProvider } from '../../PixelAgentsViewProvider.js';
import type { AgentProviderRuntime, IAgentProvider } from '../IAgentProvider.js';
import { createClaudeEventWebview } from './ClaudeAgentEventAdapter.js';

/**
 * Claude Code provider.
 *
 * This compatibility implementation owns the existing Claude-backed extension
 * runtime. Delegation keeps terminal, transcript, hook, UI, and persistence
 * behavior unchanged while placing it behind the provider boundary.
 */
export class ClaudeProvider implements IAgentProvider {
  readonly id = 'claude';

  createRuntime(context: vscode.ExtensionContext): AgentProviderRuntime {
    return new PixelAgentsViewProvider(context, createClaudeEventWebview);
  }
}
