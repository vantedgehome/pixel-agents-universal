import { describe, expect, it } from 'vitest';

import { adaptClaudeRuntimeMessage } from '../../src/providers/claude/ClaudeAgentEventAdapter.js';

describe('ClaudeAgentEventAdapter', () => {
  it('normalizes agent lifecycle messages', () => {
    expect(adaptClaudeRuntimeMessage({ type: 'agentCreated', id: 4, folderName: 'api' })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'agent.created', agentId: 4, folderName: 'api' }],
    });
    expect(adaptClaudeRuntimeMessage({ type: 'agentSelected', id: 4 })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'agent.focused', agentId: 4 }],
    });
    expect(adaptClaudeRuntimeMessage({ type: 'agentClosed', id: 4 })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'agent.removed', agentId: 4 }],
    });
  });

  it('normalizes tool activity and preserves its display label and permission state', () => {
    expect(
      adaptClaudeRuntimeMessage({
        type: 'agentToolStart',
        id: 1,
        toolId: 'tool-1',
        status: 'Reading: README.md',
        permissionActive: true,
      }),
    ).toEqual({
      type: 'agentEvents',
      events: [
        {
          type: 'activity.started',
          agentId: 1,
          activity: { id: 'tool-1', kind: 'read', label: 'Reading: README.md' },
          permissionPending: true,
        },
      ],
    });
    expect(adaptClaudeRuntimeMessage({ type: 'agentToolDone', id: 1, toolId: 'tool-1' })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'activity.completed', agentId: 1, activityId: 'tool-1' }],
    });
    expect(adaptClaudeRuntimeMessage({ type: 'agentToolsClear', id: 1 })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'activity.cleared', agentId: 1 }],
    });
  });

  it('normalizes Claude tool names to provider-neutral activity kinds', () => {
    const cases = [
      ['Read', 'read'],
      ['Grep', 'search'],
      ['Glob', 'search'],
      ['WebFetch', 'search'],
      ['WebSearch', 'search'],
      ['Write', 'write'],
      ['Edit', 'edit'],
      ['Bash', 'execute'],
      ['Task', 'delegate'],
      ['Agent', 'delegate'],
      ['UnknownTool', 'other'],
    ];

    for (const [toolName, kind] of cases) {
      const result = adaptClaudeRuntimeMessage({
        type: 'agentToolStart',
        id: 1,
        toolId: `tool-${toolName}`,
        toolName,
        status: `${toolName}: detail`,
      });
      expect(result?.events[0]).toMatchObject({
        type: 'activity.started',
        activity: { kind },
      });
    }
  });

  it('emits a canonical child lifecycle event for Claude delegation tools', () => {
    expect(
      adaptClaudeRuntimeMessage({
        type: 'agentToolStart',
        id: 2,
        toolId: 'task-1',
        toolName: 'Task',
        status: 'Subtask: inspect tests',
      }),
    ).toEqual({
      type: 'agentEvents',
      events: [
        {
          type: 'activity.started',
          agentId: 2,
          activity: { id: 'task-1', kind: 'delegate', label: 'Subtask: inspect tests' },
          permissionPending: undefined,
        },
        {
          type: 'child.started',
          agentId: 2,
          parentActivityId: 'task-1',
          label: 'inspect tests',
        },
      ],
    });
  });

  it('normalizes presence and permission messages', () => {
    expect(adaptClaudeRuntimeMessage({ type: 'agentStatus', id: 3, status: 'waiting' })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'presence.changed', agentId: 3, state: 'waiting' }],
    });
    expect(adaptClaudeRuntimeMessage({ type: 'agentToolPermission', id: 3 })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'permission.requested', agentId: 3 }],
    });
    expect(adaptClaudeRuntimeMessage({ type: 'agentToolPermissionClear', id: 3 })).toEqual({
      type: 'agentEvents',
      events: [{ type: 'permission.cleared', agentId: 3 }],
    });
  });

  it('normalizes child activity, permission, and removal messages', () => {
    expect(
      adaptClaudeRuntimeMessage({
        type: 'subagentToolStart',
        id: 5,
        parentToolId: 'task-1',
        toolId: 'sub-tool-1',
        status: 'Searching: symbol',
      }),
    ).toEqual({
      type: 'agentEvents',
      events: [
        {
          type: 'child.activity.started',
          agentId: 5,
          parentActivityId: 'task-1',
          activity: { id: 'sub-tool-1', kind: 'search', label: 'Searching: symbol' },
        },
      ],
    });
    expect(
      adaptClaudeRuntimeMessage({
        type: 'subagentToolDone',
        id: 5,
        parentToolId: 'task-1',
        toolId: 'sub-tool-1',
      }),
    ).toEqual({
      type: 'agentEvents',
      events: [
        {
          type: 'child.activity.completed',
          agentId: 5,
          parentActivityId: 'task-1',
          activityId: 'sub-tool-1',
        },
      ],
    });
    expect(
      adaptClaudeRuntimeMessage({
        type: 'subagentToolPermission',
        id: 5,
        parentToolId: 'task-1',
      }),
    ).toEqual({
      type: 'agentEvents',
      events: [{ type: 'child.permission.requested', agentId: 5, parentActivityId: 'task-1' }],
    });
    expect(
      adaptClaudeRuntimeMessage({ type: 'subagentClear', id: 5, parentToolId: 'task-1' }),
    ).toEqual({
      type: 'agentEvents',
      events: [{ type: 'child.removed', agentId: 5, parentActivityId: 'task-1' }],
    });
  });

  it('does not alter non-agent messages', () => {
    expect(adaptClaudeRuntimeMessage({ type: 'layoutLoaded', layout: {} })).toBeNull();
    expect(adaptClaudeRuntimeMessage({ type: 'agentToolStart', id: 1 })).toBeNull();
  });
});
