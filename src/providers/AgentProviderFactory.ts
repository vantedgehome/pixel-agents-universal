import { ClaudeProvider } from './claude/ClaudeProvider.js';
import type { IAgentProvider } from './IAgentProvider.js';

/**
 * Creates the provider used by the extension.
 *
 * Claude is intentionally the only registered provider in this first
 * architectural phase, preserving the existing runtime behavior.
 */
export class AgentProviderFactory {
  static createDefault(): IAgentProvider {
    return new ClaudeProvider();
  }
}
