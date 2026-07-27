import * as vscode from 'vscode';

import { COMMAND_EXPORT_DEFAULT_LAYOUT, COMMAND_SHOW_PANEL, VIEW_ID } from './constants.js';
import { AgentProviderFactory } from './providers/AgentProviderFactory.js';
import type { AgentProviderRuntime } from './providers/IAgentProvider.js';

let providerRuntime: AgentProviderRuntime | undefined;

export function activate(context: vscode.ExtensionContext) {
  console.log(`[Pixel Agents] PIXEL_AGENTS_DEBUG=${process.env.PIXEL_AGENTS_DEBUG ?? 'not set'}`);
  const provider = AgentProviderFactory.createDefault();
  const runtime = provider.createRuntime(context);
  providerRuntime = runtime;

  context.subscriptions.push(vscode.window.registerWebviewViewProvider(VIEW_ID, runtime));

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMAND_SHOW_PANEL, () => {
      vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(COMMAND_EXPORT_DEFAULT_LAYOUT, () => {
      runtime.exportDefaultLayout();
    }),
  );
}

export function deactivate() {
  providerRuntime?.dispose();
}
