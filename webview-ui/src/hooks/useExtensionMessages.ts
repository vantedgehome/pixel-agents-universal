import { useEffect, useRef, useState } from 'react';

import type { AgentEvent, AgentEventsMessage } from '../../../shared/agentEvents.ts';
import { playDoneSound, playPermissionSound, setSoundEnabled } from '../notificationSound.js';
import type { OfficeState } from '../office/engine/officeState.js';
import { setFloorSprites } from '../office/floorTiles.js';
import { buildDynamicCatalog } from '../office/layout/furnitureCatalog.js';
import { migrateLayoutColors } from '../office/layout/layoutSerializer.js';
import { setCharacterTemplates } from '../office/sprites/spriteData.js';
import type { OfficeLayout, ToolActivity } from '../office/types.js';
import { setWallSprites } from '../office/wallTiles.js';
import { vscode } from '../vscodeApi.js';

export interface SubagentCharacter {
  id: number;
  parentAgentId: number;
  parentToolId: string;
  label: string;
}

interface FurnitureAsset {
  id: string;
  name: string;
  label: string;
  category: string;
  file: string;
  width: number;
  height: number;
  footprintW: number;
  footprintH: number;
  isDesk: boolean;
  canPlaceOnWalls: boolean;
  groupId?: string;
  canPlaceOnSurfaces?: boolean;
  backgroundTiles?: number;
  orientation?: string;
  state?: string;
  mirrorSide?: boolean;
  rotationScheme?: string;
  animationGroup?: string;
  frame?: number;
}

export interface WorkspaceFolder {
  name: string;
  path: string;
}

interface ExtensionMessageState {
  agents: number[];
  selectedAgent: number | null;
  agentTools: Record<number, ToolActivity[]>;
  agentStatuses: Record<number, string>;
  subagentTools: Record<number, Record<string, ToolActivity[]>>;
  subagentCharacters: SubagentCharacter[];
  layoutReady: boolean;
  layoutWasReset: boolean;
  loadedAssets?: { catalog: FurnitureAsset[]; sprites: Record<string, string[][]> };
  workspaceFolders: WorkspaceFolder[];
  externalAssetDirectories: string[];
  lastSeenVersion: string;
  extensionVersion: string;
  watchAllSessions: boolean;
  setWatchAllSessions: (v: boolean) => void;
  alwaysShowLabels: boolean;
  hooksEnabled: boolean;
  setHooksEnabled: (v: boolean) => void;
  hooksInfoShown: boolean;
}

function saveAgentSeats(os: OfficeState): void {
  const seats: Record<number, { palette: number; hueShift: number; seatId: string | null }> = {};
  for (const ch of os.characters.values()) {
    if (ch.isSubagent) continue;
    seats[ch.id] = { palette: ch.palette, hueShift: ch.hueShift, seatId: ch.seatId };
  }
  vscode.postMessage({ type: 'saveAgentSeats', seats });
}

export function useExtensionMessages(
  getOfficeState: () => OfficeState,
  onLayoutLoaded?: (layout: OfficeLayout) => void,
  isEditDirty?: () => boolean,
): ExtensionMessageState {
  const [agents, setAgents] = useState<number[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<number | null>(null);
  const [agentTools, setAgentTools] = useState<Record<number, ToolActivity[]>>({});
  const [agentStatuses, setAgentStatuses] = useState<Record<number, string>>({});
  const [subagentTools, setSubagentTools] = useState<
    Record<number, Record<string, ToolActivity[]>>
  >({});
  const [subagentCharacters, setSubagentCharacters] = useState<SubagentCharacter[]>([]);
  const [layoutReady, setLayoutReady] = useState(false);
  const [layoutWasReset, setLayoutWasReset] = useState(false);
  const [loadedAssets, setLoadedAssets] = useState<
    { catalog: FurnitureAsset[]; sprites: Record<string, string[][]> } | undefined
  >();
  const [workspaceFolders, setWorkspaceFolders] = useState<WorkspaceFolder[]>([]);
  const [externalAssetDirectories, setExternalAssetDirectories] = useState<string[]>([]);
  const [lastSeenVersion, setLastSeenVersion] = useState('');
  const [extensionVersion, setExtensionVersion] = useState('');
  const [watchAllSessions, setWatchAllSessions] = useState(false);
  const [alwaysShowLabels, setAlwaysShowLabels] = useState(false);
  const [hooksEnabled, setHooksEnabled] = useState(true);
  const [hooksInfoShown, setHooksInfoShown] = useState(true);

  // Track whether initial layout has been loaded (ref to avoid re-render)
  const layoutReadyRef = useRef(false);

  useEffect(() => {
    // Buffer agents from existingAgents until layout is loaded
    let pendingAgents: Array<{
      id: number;
      palette?: number;
      hueShift?: number;
      seatId?: string;
      folderName?: string;
    }> = [];

    const handleAgentEvent = (event: AgentEvent, os: OfficeState): void => {
      const id = event.agentId;
      switch (event.type) {
        case 'agent.created':
          setAgents((prev) => (prev.includes(id) ? prev : [...prev, id]));
          setSelectedAgent(id);
          os.addAgent(id, undefined, undefined, undefined, undefined, event.folderName);
          saveAgentSeats(os);
          break;
        case 'agent.removed':
          setAgents((prev) => prev.filter((agentId) => agentId !== id));
          setSelectedAgent((prev) => (prev === id ? null : prev));
          setAgentTools((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setAgentStatuses((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setSubagentTools((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          os.removeAllSubagents(id);
          setSubagentCharacters((prev) => prev.filter((child) => child.parentAgentId !== id));
          os.removeAgent(id);
          break;
        case 'agent.focused':
          setSelectedAgent(id);
          break;
        case 'activity.started': {
          const { activity, permissionPending } = event;
          setAgentTools((prev) => {
            const list = prev[id] || [];
            if (list.some((tool) => tool.toolId === activity.id)) return prev;
            return {
              ...prev,
              [id]: [
                ...list,
                {
                  toolId: activity.id,
                  status: activity.label,
                  done: false,
                  permissionWait: permissionPending || false,
                },
              ],
            };
          });
          os.setAgentTool(id, activity.kind);
          os.setAgentActive(id, true);
          if (!permissionPending) {
            os.clearPermissionBubble(id);
          }
          break;
        }
        case 'activity.completed':
          setAgentTools((prev) => {
            const list = prev[id];
            if (!list) return prev;
            return {
              ...prev,
              [id]: list.map((tool) =>
                tool.toolId === event.activityId ? { ...tool, done: true } : tool,
              ),
            };
          });
          break;
        case 'activity.cleared':
          setAgentTools((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setSubagentTools((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          os.removeAllSubagents(id);
          setSubagentCharacters((prev) => prev.filter((child) => child.parentAgentId !== id));
          os.setAgentTool(id, null);
          os.clearPermissionBubble(id);
          break;
        case 'presence.changed':
          setAgentStatuses((prev) => {
            if (event.state === 'active') {
              if (!(id in prev)) return prev;
              const next = { ...prev };
              delete next[id];
              return next;
            }
            return { ...prev, [id]: event.state };
          });
          os.setAgentActive(id, event.state === 'active');
          if (event.state === 'waiting') {
            os.showWaitingBubble(id);
            playDoneSound();
          }
          break;
        case 'permission.requested':
          setAgentTools((prev) => {
            const list = prev[id];
            if (!list) return prev;
            return {
              ...prev,
              [id]: list.map((tool) => (tool.done ? tool : { ...tool, permissionWait: true })),
            };
          });
          os.showPermissionBubble(id);
          playPermissionSound();
          break;
        case 'permission.cleared':
          setAgentTools((prev) => {
            const list = prev[id];
            if (!list) return prev;
            const hasPermission = list.some((tool) => tool.permissionWait);
            if (!hasPermission) return prev;
            return {
              ...prev,
              [id]: list.map((tool) =>
                tool.permissionWait ? { ...tool, permissionWait: false } : tool,
              ),
            };
          });
          os.clearPermissionBubble(id);
          for (const [subId, meta] of os.subagentMeta) {
            if (meta.parentAgentId === id) {
              os.clearPermissionBubble(subId);
            }
          }
          break;
        case 'child.started': {
          const subId = os.addSubagent(id, event.parentActivityId);
          setSubagentCharacters((prev) => {
            if (prev.some((child) => child.id === subId)) return prev;
            return [
              ...prev,
              {
                id: subId,
                parentAgentId: id,
                parentToolId: event.parentActivityId,
                label: event.label,
              },
            ];
          });
          break;
        }
        case 'child.activity.started': {
          const { activity, parentActivityId } = event;
          setSubagentTools((prev) => {
            const agentSubs = prev[id] || {};
            const list = agentSubs[parentActivityId] || [];
            if (list.some((tool) => tool.toolId === activity.id)) return prev;
            return {
              ...prev,
              [id]: {
                ...agentSubs,
                [parentActivityId]: [
                  ...list,
                  { toolId: activity.id, status: activity.label, done: false },
                ],
              },
            };
          });
          const subId = os.getSubagentId(id, parentActivityId);
          if (subId !== null) {
            os.setAgentTool(subId, activity.kind);
            os.setAgentActive(subId, true);
          }
          break;
        }
        case 'child.activity.completed':
          setSubagentTools((prev) => {
            const agentSubs = prev[id];
            if (!agentSubs) return prev;
            const list = agentSubs[event.parentActivityId];
            if (!list) return prev;
            return {
              ...prev,
              [id]: {
                ...agentSubs,
                [event.parentActivityId]: list.map((tool) =>
                  tool.toolId === event.activityId ? { ...tool, done: true } : tool,
                ),
              },
            };
          });
          break;
        case 'child.permission.requested': {
          const subId = os.getSubagentId(id, event.parentActivityId);
          if (subId !== null) {
            os.showPermissionBubble(subId);
          }
          break;
        }
        case 'child.removed':
          setSubagentTools((prev) => {
            const agentSubs = prev[id];
            if (!agentSubs || !(event.parentActivityId in agentSubs)) return prev;
            const next = { ...agentSubs };
            delete next[event.parentActivityId];
            if (Object.keys(next).length === 0) {
              const outer = { ...prev };
              delete outer[id];
              return outer;
            }
            return { ...prev, [id]: next };
          });
          os.removeSubagent(id, event.parentActivityId);
          setSubagentCharacters((prev) =>
            prev.filter(
              (child) =>
                !(child.parentAgentId === id && child.parentToolId === event.parentActivityId),
            ),
          );
          break;
      }
    };

    const handler = (e: MessageEvent) => {
      const msg = e.data;
      const os = getOfficeState();

      if (msg.type === 'layoutLoaded') {
        // Skip external layout updates while editor has unsaved changes
        if (layoutReadyRef.current && isEditDirty?.()) {
          console.log('[Webview] Skipping external layout update — editor has unsaved changes');
          return;
        }
        const rawLayout = msg.layout as OfficeLayout | null;
        const layout = rawLayout && rawLayout.version === 1 ? migrateLayoutColors(rawLayout) : null;
        if (layout) {
          os.rebuildFromLayout(layout);
          onLayoutLoaded?.(layout);
        } else {
          // Default layout — snapshot whatever OfficeState built
          onLayoutLoaded?.(os.getLayout());
        }
        // Add buffered agents now that layout (and seats) are correct
        for (const p of pendingAgents) {
          os.addAgent(p.id, p.palette, p.hueShift, p.seatId, true, p.folderName);
        }
        pendingAgents = [];
        layoutReadyRef.current = true;
        setLayoutReady(true);
        if (msg.wasReset) {
          setLayoutWasReset(true);
        }
        if (os.characters.size > 0) {
          saveAgentSeats(os);
        }
      } else if (msg.type === 'agentEvents') {
        for (const event of (msg as AgentEventsMessage).events) {
          handleAgentEvent(event, os);
        }
      } else if (msg.type === 'existingAgents') {
        const incoming = msg.agents as number[];
        const meta = (msg.agentMeta || {}) as Record<
          number,
          { palette?: number; hueShift?: number; seatId?: string }
        >;
        const folderNames = (msg.folderNames || {}) as Record<number, string>;
        // Buffer agents — they'll be added in layoutLoaded after seats are built
        for (const id of incoming) {
          const m = meta[id];
          pendingAgents.push({
            id,
            palette: m?.palette,
            hueShift: m?.hueShift,
            seatId: m?.seatId,
            folderName: folderNames[id],
          });
        }
        setAgents((prev) => {
          const ids = new Set(prev);
          const merged = [...prev];
          for (const id of incoming) {
            if (!ids.has(id)) {
              merged.push(id);
            }
          }
          return merged.sort((a, b) => a - b);
        });
      } else if (msg.type === 'characterSpritesLoaded') {
        const characters = msg.characters as Array<{
          down: string[][][];
          up: string[][][];
          right: string[][][];
        }>;
        console.log(`[Webview] Received ${characters.length} pre-colored character sprites`);
        setCharacterTemplates(characters);
      } else if (msg.type === 'floorTilesLoaded') {
        const sprites = msg.sprites as string[][][];
        console.log(`[Webview] Received ${sprites.length} floor tile patterns`);
        setFloorSprites(sprites);
      } else if (msg.type === 'wallTilesLoaded') {
        const sets = msg.sets as string[][][][];
        console.log(`[Webview] Received ${sets.length} wall tile set(s)`);
        setWallSprites(sets);
      } else if (msg.type === 'workspaceFolders') {
        const folders = msg.folders as WorkspaceFolder[];
        setWorkspaceFolders(folders);
      } else if (msg.type === 'settingsLoaded') {
        const soundOn = msg.soundEnabled as boolean;
        setSoundEnabled(soundOn);
        if (typeof msg.watchAllSessions === 'boolean') {
          setWatchAllSessions(msg.watchAllSessions as boolean);
        }
        if (typeof msg.alwaysShowLabels === 'boolean') {
          setAlwaysShowLabels(msg.alwaysShowLabels as boolean);
        }
        if (typeof msg.hooksEnabled === 'boolean') {
          setHooksEnabled(msg.hooksEnabled as boolean);
        }
        if (typeof msg.hooksInfoShown === 'boolean') {
          setHooksInfoShown(msg.hooksInfoShown as boolean);
        }
        if (Array.isArray(msg.externalAssetDirectories)) {
          setExternalAssetDirectories(msg.externalAssetDirectories as string[]);
        }
        if (typeof msg.lastSeenVersion === 'string') {
          setLastSeenVersion(msg.lastSeenVersion as string);
        }
        if (typeof msg.extensionVersion === 'string') {
          setExtensionVersion(msg.extensionVersion as string);
        }
      } else if (msg.type === 'externalAssetDirectoriesUpdated') {
        if (Array.isArray(msg.dirs)) {
          setExternalAssetDirectories(msg.dirs as string[]);
        }
      } else if (msg.type === 'furnitureAssetsLoaded') {
        try {
          const catalog = msg.catalog as FurnitureAsset[];
          const sprites = msg.sprites as Record<string, string[][]>;
          console.log(`📦 Webview: Loaded ${catalog.length} furniture assets`);
          // Build dynamic catalog immediately so getCatalogEntry() works when layoutLoaded arrives next
          buildDynamicCatalog({ catalog, sprites });
          setLoadedAssets({ catalog, sprites });
        } catch (err) {
          console.error(`❌ Webview: Error processing furnitureAssetsLoaded:`, err);
        }
      }
    };
    window.addEventListener('message', handler);
    vscode.postMessage({ type: 'webviewReady' });
    return () => window.removeEventListener('message', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getOfficeState]);

  return {
    agents,
    selectedAgent,
    agentTools,
    agentStatuses,
    subagentTools,
    subagentCharacters,
    layoutReady,
    layoutWasReset,
    loadedAssets,
    workspaceFolders,
    externalAssetDirectories,
    lastSeenVersion,
    extensionVersion,
    watchAllSessions,
    setWatchAllSessions,
    alwaysShowLabels,
    hooksEnabled,
    setHooksEnabled,
    hooksInfoShown,
  };
}
