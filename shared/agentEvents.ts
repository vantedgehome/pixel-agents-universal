export const ActivityKind = {
  READ: 'read',
  SEARCH: 'search',
  WRITE: 'write',
  EDIT: 'edit',
  EXECUTE: 'execute',
  DELEGATE: 'delegate',
  THINK: 'think',
  OTHER: 'other',
} as const;

export type ActivityKind = (typeof ActivityKind)[keyof typeof ActivityKind];

export interface AgentActivity {
  id: string;
  kind: ActivityKind;
  label: string;
}

export type AgentEvent =
  | { type: 'agent.created'; agentId: number; folderName?: string }
  | { type: 'agent.removed'; agentId: number }
  | { type: 'agent.focused'; agentId: number }
  | {
      type: 'activity.started';
      agentId: number;
      activity: AgentActivity;
      permissionPending?: boolean;
    }
  | { type: 'activity.completed'; agentId: number; activityId: string }
  | { type: 'activity.cleared'; agentId: number }
  | { type: 'presence.changed'; agentId: number; state: 'active' | 'waiting' }
  | { type: 'permission.requested'; agentId: number }
  | { type: 'permission.cleared'; agentId: number }
  | {
      type: 'child.started';
      agentId: number;
      parentActivityId: string;
      label: string;
    }
  | {
      type: 'child.activity.started';
      agentId: number;
      parentActivityId: string;
      activity: AgentActivity;
    }
  | {
      type: 'child.activity.completed';
      agentId: number;
      parentActivityId: string;
      activityId: string;
    }
  | { type: 'child.permission.requested'; agentId: number; parentActivityId: string }
  | { type: 'child.removed'; agentId: number; parentActivityId: string };

export interface AgentEventsMessage {
  type: 'agentEvents';
  events: AgentEvent[];
}
