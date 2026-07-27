# Agent provider architecture

## Overview

Pixel Agents accesses its AI coding-agent integration through
`IAgentProvider`. The extension entry point creates the default provider through
`AgentProviderFactory` and does not construct a concrete provider directly.

The dependency direction is:

```text
Extension application
    ↓
IAgentProvider
    ↓
AgentProviderFactory
    ↓
ClaudeProvider
    ↓
Existing Claude Code implementation
```

Claude Code is the only provider registered in v1.3.0. The provider layer is an
architectural boundary only; it does not change terminal commands, transcript
watching, hooks, settings, persistence, visible UI behavior, or animations.

## Canonical agent events

Provider activity crosses into the webview through the discriminated
`AgentEvent` union in `shared/agentEvents.ts`. The protocol represents:

- agent creation, removal, and focus
- activity start, completion, and clearing
- active/waiting presence
- permission request and resolution
- child-agent creation, activity, permission, and removal

Activities contain a stable ID, human-readable label, and provider-neutral
`ActivityKind`: `read`, `search`, `write`, `edit`, `execute`, `delegate`,
`think`, or `other`.

The webview receives one `agentEvents` envelope containing one or more canonical
events. It does not consume Claude hook names, Claude JSONL record names,
`tool_use`/`tool_result` blocks, Claude tool names, or the legacy
`agentToolStart`/`subagentToolStart` message protocol.

`ClaudeAgentEventAdapter` is the anti-corruption layer between the existing
Claude runtime and this canonical protocol. It:

1. accepts the existing runtime messages;
2. maps Claude tool names and display-status prefixes to `ActivityKind`;
3. translates Claude `Task`/`Agent` activity into explicit child-agent events;
4. preserves IDs, labels, permission state, ordering, and timing; and
5. passes non-agent bootstrap messages through unchanged.

`ClaudeProvider` injects this adapter when it creates the runtime. The generic
runtime only knows that it has an event-webview factory; it does not select or
construct the Claude adapter.

## `IAgentProvider`

`src/providers/IAgentProvider.ts` describes only the provider capabilities
currently required by the extension host:

- a stable provider ID
- creation of a provider runtime for one extension host

It intentionally contains no Claude command flags, transcript paths, hook names,
tool names, or event schemas.

`AgentProviderRuntime` is a separate host-facing contract. It carries VS Code
webview resolution, the existing developer layout-export operation, and
deterministic disposal. Keeping those concerns out of `IAgentProvider` prevents
office-layout and view-host responsibilities from being mistaken for AI-provider
capabilities.

The runtime contract is a deliberately narrow compatibility seam. A later phase
can split host rendering from provider session/event responsibilities without
changing how the extension selects providers.

## `AgentProviderFactory`

`src/providers/AgentProviderFactory.ts` is the single construction point for
providers. `createDefault()` currently returns `ClaudeProvider`, preserving
Claude as the unconditional default.

Future provider selection belongs in the factory (or a registry used by it), not
in `extension.ts` or the webview. Provider selection must remain independent of
activity rendering.

## `ClaudeProvider`

`src/providers/claude/ClaudeProvider.ts` implements `IAgentProvider` and owns the
existing Claude-backed runtime through composition. It delegates to the existing
implementation so this phase cannot alter:

- Claude terminal creation or command-line arguments
- JSONL discovery, polling, parsing, `/clear`, or resume handling
- Claude Code hook installation and local hook delivery
- agent restoration and persistence
- extension/webview messages
- UI state or character animations

The wrapper is also the migration boundary for moving Claude-specific
collaborators into the provider package in later phases.

## Lifecycle

1. VS Code calls `activate()`.
2. `AgentProviderFactory.createDefault()` constructs `ClaudeProvider`.
3. The application calls `ClaudeProvider.createRuntime(context)`, which creates
   the existing Claude-backed implementation.
4. VS Code calls `resolveWebviewView()` through `AgentProviderRuntime`.
5. The existing Claude terminal, transcript, hook, and webview lifecycles run
   unchanged.
6. VS Code calls `deactivate()`.
7. The application calls `AgentProviderRuntime.dispose()`, which delegates
   cleanup to the existing implementation.

## Extension points

A future provider will:

1. implement `IAgentProvider`;
2. keep its provider-specific commands, storage, parsing, hooks, and API logic
   inside its provider package;
3. be registered with `AgentProviderFactory` or a future provider registry; and
4. emit the same provider-neutral application and webview behavior.

Before a second provider is added, the compatibility seam should be refined so
that terminal hosting, session discovery, raw-event normalization, canonical
agent state, and webview projection are separate contracts. In particular, raw
Claude JSONL and hook semantics must not be copied into another implementation.
