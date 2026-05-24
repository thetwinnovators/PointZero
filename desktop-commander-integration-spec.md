# Desktop Commander Integration Spec for FlowAgent

## Overview

Desktop Commander should be integrated into FlowAgent as a local execution adapter that powers approved terminal, file, script, and desktop-adjacent workflows.[cite:499][cite:501] It should not be exposed as unrestricted shell access. Instead, it should operate through the existing FlowAgent direction of tool registry, approval policies, daemon-mediated execution, and workflow logging.[cite:338][cite:389]

This integration fits the broader goal of turning FlowAgent / FlowAgent into a personal operator system that can do real work on the computer while staying inspectable and safe.[cite:312][cite:129]

## Role in the system

Desktop Commander should become the local action layer for workflows that need computer-side execution.[cite:131] It complements other tools such as filesystem, Git, search, browser automation, messaging tools, and reporting tools.

### Typical responsibilities

- run safe terminal commands
- inspect files and directories
- create, move, rename, and edit files with approval
- orchestrate local scripts
- gather machine-local context for workflows
- generate local artifacts for downstream steps

## Product goals

The integration should achieve five goals:[cite:332][cite:389]

- give FlowAgent real local execution power
- keep execution auditable and policy-controlled
- map Desktop Commander actions to named workflows instead of vague commands
- make tool health and access state visible
- allow future expansion without making the UI feel dangerous or raw

## Integration model

Desktop Commander should be added to the FlowAgent tool registry as a first-class tool adapter.[cite:338] The adapter should include:

- tool ID
- display name
- capability list
- supported action schemas
- allowed root paths
- allowed command patterns
- read/write permissions
- approval policy
- health status
- last success / last error
- linked workflows

## Suggested capabilities

| Capability | Description |
|---|---|
| file_read | Inspect approved local files |
| file_write | Create or edit approved local files |
| file_move | Rename or move files in allowed roots |
| file_delete | Remove files only with strong approval |
| dir_list | List and inspect directories |
| shell_run | Run approved command patterns |
| script_run | Execute pre-approved scripts |
| process_check | Inspect status of selected local processes |
| artifact_prepare | Stage outputs for downstream workflows |

## Execution architecture

Desktop Commander actions should flow through the standalone local daemon rather than the browser directly.[cite:131] This preserves the right execution boundary for local operations and fits the broader architecture already recommended for FlowAgent.

### Flow

1. User or workflow requests a task.
2. FlowAgent resolves intent and relevant use case.
3. Tool router evaluates whether Desktop Commander is the right tool.
4. Policy layer checks path access, command class, and approval level.
5. Daemon executes the action.
6. Result is logged and surfaced back into the workflow run.
7. Output is optionally passed to another tool, such as Telegram or reporting.

## Context awareness requirements

Desktop Commander should not be chosen only because it is available. FlowAgent should consider:

- requested use case
- current workflow state
- whether a safer tool can do the job instead
- daemon health
- allowed path scope
- whether the action is read, write, or execute
- whether approval has already been granted

This matches the user's requirement that Flow AI be context aware of its tools and use cases.[cite:332]

## Workflow-first UX

The UI should not emphasize “run command.” It should emphasize meaningful tasks like:

- Generate repo health report
- Prepare project status brief
- Extract tasks from notes
- Run CSV analysis
- Stage Telegram report files

This keeps Desktop Commander inside the operator model rather than turning FlowAgent into a raw terminal shell.[cite:332][cite:381]

## Health and status model

Desktop Commander should expose clear health states:

- Connected
- Authenticated if relevant
- Healthy
- Runnable
- Degraded
- Offline

The tool detail view should show:

- current state
- allowed roots
- last successful action
- last failed action
- approval defaults
- linked workflows

## Logging requirements

All Desktop Commander usage must be logged in workflow history and tool execution history.[cite:332]

### Log fields

- run ID
- workflow ID
- tool ID
- requested action
- normalized command or operation type
- target path
- approval state
- start time
- end time
- duration
- result summary
- changed files if any
- stdout / stderr summary when appropriate
- error details

## Recommended rollout phases

### Phase 1: Read-heavy local operations

Deliver:

- file read
- directory listing
- safe shell checks
- repo scan workflows
- health checks
- full logging

### Phase 2: Controlled write operations

Deliver:

- create file
- edit file
- move / rename file
- artifact staging
- explicit approval prompts

### Phase 3: Script orchestration

Deliver:

- pre-approved script execution
- named local routines
- chained local workflows
- stronger result summarization

### Phase 4: Advanced operator actions

Deliver:

- richer process support
- local automation packs
- more context-aware tool selection
- tighter workflow chaining with other tools

## Recommendation

Desktop Commander should be integrated as a tightly controlled local execution capability that empowers AI coding, productivity automations, marketing asset prep, and local analysis work while preserving approval gates and full traceability.[cite:499][cite:338] That is the strongest path to making FlowAgent meaningfully operational on the user's computer without making it reckless.[cite:131][cite:389]
