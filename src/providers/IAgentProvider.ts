import type * as vscode from 'vscode';

/** Runtime created by an agent provider for the current extension host. */
export interface AgentProviderRuntime extends vscode.WebviewViewProvider {
  /** Export the current office layout as the next bundled default revision. */
  exportDefaultLayout(): void;

  /** Stop runtime resources and release active integrations. */
  dispose(): void;
}

/**
 * Provider boundary used by the Pixel Agents extension.
 *
 * Implementations own the integration details for one kind of AI coding agent.
 * Provider-specific commands, storage, events, and transports stay behind this
 * interface.
 */
export interface IAgentProvider {
  /** Stable provider identifier used by the provider factory. */
  readonly id: string;

  /** Create this provider's runtime for the current extension host. */
  createRuntime(context: vscode.ExtensionContext): AgentProviderRuntime;
}
