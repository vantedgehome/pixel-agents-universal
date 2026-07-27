import type * as vscode from 'vscode';

import {
  ActivityKind,
  type ActivityKind as ActivityKindValue,
  type AgentEvent,
  type AgentEventsMessage,
} from '../../../shared/agentEvents.js';

interface ClaudeRuntimeMessage {
  type?: string;
  id?: number;
  toolId?: string;
  parentToolId?: string;
  status?: string;
  toolName?: string;
  folderName?: string;
  permissionActive?: boolean;
}

const STATUS_TOOL_NAMES: ReadonlyArray<readonly [string, string]> = [
  ['Searching web', 'WebSearch'],
  ['Reading', 'Read'],
  ['Searching', 'Grep'],
  ['Globbing', 'Glob'],
  ['Fetching', 'WebFetch'],
  ['Writing', 'Write'],
  ['Editing', 'Edit'],
  ['Running', 'Bash'],
  ['Subtask:', 'Task'],
  ['Task:', 'Task'],
];

function toolNameFromMessage(message: ClaudeRuntimeMessage): string {
  if (message.toolName) return message.toolName;
  const status = message.status ?? '';
  for (const [prefix, toolName] of STATUS_TOOL_NAMES) {
    if (status.startsWith(prefix)) return toolName;
  }
  return status.split(/[\s:]/)[0] || '';
}

function activityKind(toolName: string): ActivityKindValue {
  if (toolName === 'Read') return ActivityKind.READ;
  if (
    toolName === 'Grep' ||
    toolName === 'Glob' ||
    toolName === 'WebFetch' ||
    toolName === 'WebSearch'
  ) {
    return ActivityKind.SEARCH;
  }
  if (toolName === 'Write') return ActivityKind.WRITE;
  if (toolName === 'Edit') return ActivityKind.EDIT;
  if (toolName === 'Bash') return ActivityKind.EXECUTE;
  if (toolName === 'Task' || toolName === 'Agent') return ActivityKind.DELEGATE;
  return ActivityKind.OTHER;
}

function required<T>(value: T | undefined): T | null {
  return value === undefined ? null : value;
}

/** Converts existing Claude runtime messages into provider-neutral AgentEvents. */
export function adaptClaudeRuntimeMessage(message: unknown): AgentEventsMessage | null {
  if (!message || typeof message !== 'object') return null;
  const raw = message as ClaudeRuntimeMessage;
  const agentId = required(raw.id);

  if (raw.type === 'agentCreated' && agentId !== null) {
    return {
      type: 'agentEvents',
      events: [{ type: 'agent.created', agentId, folderName: raw.folderName }],
    };
  }
  if (raw.type === 'agentClosed' && agentId !== null) {
    return { type: 'agentEvents', events: [{ type: 'agent.removed', agentId }] };
  }
  if (raw.type === 'agentSelected' && agentId !== null) {
    return { type: 'agentEvents', events: [{ type: 'agent.focused', agentId }] };
  }
  if (
    raw.type === 'agentToolStart' &&
    agentId !== null &&
    raw.toolId !== undefined &&
    raw.status !== undefined
  ) {
    const toolName = toolNameFromMessage(raw);
    const events: AgentEvent[] = [
      {
        type: 'activity.started',
        agentId,
        activity: { id: raw.toolId, kind: activityKind(toolName), label: raw.status },
        permissionPending: raw.permissionActive,
      },
    ];
    if (toolName === 'Task' || toolName === 'Agent') {
      const label = raw.status.startsWith('Subtask:')
        ? raw.status.slice('Subtask:'.length).trim()
        : '';
      events.push({
        type: 'child.started',
        agentId,
        parentActivityId: raw.toolId,
        label,
      });
    }
    return { type: 'agentEvents', events };
  }
  if (raw.type === 'agentToolDone' && agentId !== null && raw.toolId !== undefined) {
    return {
      type: 'agentEvents',
      events: [{ type: 'activity.completed', agentId, activityId: raw.toolId }],
    };
  }
  if (raw.type === 'agentToolsClear' && agentId !== null) {
    return { type: 'agentEvents', events: [{ type: 'activity.cleared', agentId }] };
  }
  if (
    raw.type === 'agentStatus' &&
    agentId !== null &&
    (raw.status === 'active' || raw.status === 'waiting')
  ) {
    return {
      type: 'agentEvents',
      events: [{ type: 'presence.changed', agentId, state: raw.status }],
    };
  }
  if (raw.type === 'agentToolPermission' && agentId !== null) {
    return { type: 'agentEvents', events: [{ type: 'permission.requested', agentId }] };
  }
  if (raw.type === 'agentToolPermissionClear' && agentId !== null) {
    return { type: 'agentEvents', events: [{ type: 'permission.cleared', agentId }] };
  }
  if (
    raw.type === 'subagentToolStart' &&
    agentId !== null &&
    raw.parentToolId !== undefined &&
    raw.toolId !== undefined &&
    raw.status !== undefined
  ) {
    return {
      type: 'agentEvents',
      events: [
        {
          type: 'child.activity.started',
          agentId,
          parentActivityId: raw.parentToolId,
          activity: {
            id: raw.toolId,
            kind: activityKind(toolNameFromMessage(raw)),
            label: raw.status,
          },
        },
      ],
    };
  }
  if (
    raw.type === 'subagentToolDone' &&
    agentId !== null &&
    raw.parentToolId !== undefined &&
    raw.toolId !== undefined
  ) {
    return {
      type: 'agentEvents',
      events: [
        {
          type: 'child.activity.completed',
          agentId,
          parentActivityId: raw.parentToolId,
          activityId: raw.toolId,
        },
      ],
    };
  }
  if (raw.type === 'subagentToolPermission' && agentId !== null && raw.parentToolId !== undefined) {
    return {
      type: 'agentEvents',
      events: [
        {
          type: 'child.permission.requested',
          agentId,
          parentActivityId: raw.parentToolId,
        },
      ],
    };
  }
  if (raw.type === 'subagentClear' && agentId !== null && raw.parentToolId !== undefined) {
    return {
      type: 'agentEvents',
      events: [{ type: 'child.removed', agentId, parentActivityId: raw.parentToolId }],
    };
  }
  return null;
}

/**
 * Wraps a VS Code webview so existing Claude runtime messages are normalized at
 * the provider boundary before delivery to the UI.
 */
export function createClaudeEventWebview(webview: vscode.Webview): vscode.Webview {
  return new Proxy(webview, {
    get(target, property, receiver) {
      if (property === 'postMessage') {
        return (message: unknown) =>
          target.postMessage(adaptClaudeRuntimeMessage(message) ?? message);
      }
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
