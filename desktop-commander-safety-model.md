# Desktop Commander Permission Model for FlowAgent

## Overview

Desktop Commander needs a stricter permission model than most other tools because it can affect the local machine directly through file operations, command execution, and script orchestration.[cite:131][cite:338] The permission system should therefore be explicit, layered, and easy to inspect from the UI.[cite:389]

The goal is not just to block dangerous actions. The goal is to make local execution trustworthy enough that FlowAgent can actually be used for real work.[cite:312][cite:332]

## Permission design goals

- safe by default
- readable in the UI
- scoped by action type and path
- compatible with workflow approvals
- fully logged
- easy to tighten or relax later

## Permission levels

| Level | Meaning | Example |
|---|---|---|
| Read only | Can inspect but not change | list directory, read file |
| Controlled write | Can modify files in approved roots after approval | create report file |
| Controlled execute | Can run approved commands or scripts after approval | run analysis script |
| Restricted | Too risky for normal use; blocked or separately unlocked | delete outside safe root, arbitrary shell |

## Action classes

### Read class

Safe default operations:

- list directory
- inspect metadata
- read file contents
- check process status
- inspect logs

Default policy: allowed in approved roots, usually without per-action approval if the workflow itself was approved.[cite:389]

### Write class

Moderate-risk operations:

- create file
- edit file
- move file
- rename file
- create folder
- append to log or report

Default policy: approval required unless the action is part of a previously approved named workflow and limited to safe directories.[cite:338]

### Execute class

Higher-risk operations:

- run command
- run local script
- invoke local toolchain command
- run maintenance routine

Default policy: approval required, command normalization required, and allowlist matching required.[cite:131]

### Restricted class

High-risk operations:

- arbitrary shell execution
- destructive delete
- access to sensitive directories
- credential file access
- system-wide changes
- anything tied to real-money execution without explicit stronger gating

Default policy: blocked by default.[cite:129][cite:131]

## Path allowlist model

Desktop Commander should only be able to act inside approved root paths.[cite:389]

### Example approved roots

- project workspaces
- FlowAgent export folders
- notes / docs folders
- report output folders
- temp working folders

### Example blocked or extra-restricted paths

- home-level secrets folders
- SSH keys
- browser profile storage
- system directories
- package manager global directories unless explicitly approved

Each action should resolve the final target path before execution and check whether it falls inside an allowed root.

## Command allowlist model

The system should avoid freeform shell access in normal workflows.[cite:131]

### Preferred model

- allow named commands or command templates
- allow vetted scripts by ID or path
- normalize commands before execution
- reject commands containing risky patterns unless explicitly elevated

### Example safe command categories

- git status or repo inspection
- local lint or test commands in known projects
- CSV analysis scripts
- markdown generation routines
- daemon health checks

### Example risky command categories

- recursive deletes
- permission changes
- network-sensitive credential commands
- arbitrary curl or remote execution chains
- destructive system maintenance

## Approval model

Approval should work at more than one level.

### 1. Workflow approval

If the user runs a named workflow like “Repo Health Scan,” that grants approval for the specific read-safe actions inside that workflow.[cite:332]

### 2. Step approval

If a workflow reaches a write or execute step outside its default safety level, FlowAgent should stop and request step-level approval.[cite:338]

### 3. Elevated approval

Restricted actions should require a stronger confirmation flow and may remain disabled in v1.

## Example policy table

| Operation | Default policy |
|---|---|
| Read project file | Allow in approved root |
| Write markdown report | Approve unless part of pre-approved workflow |
| Rename file in output folder | Approve |
| Run approved local analysis script | Approve |
| Run arbitrary shell command | Block or restrict |
| Delete files recursively | Restrict |
| Read secrets directory | Block |

## Audit and logging requirements

Every permission decision should be logged.[cite:332]

### Required fields

- request ID
- workflow ID
- tool ID
- action class
- target path
- normalized command if relevant
- policy match result
- approval requested or not
- approval granted, denied, or bypassed
- executor identity
- timestamp
- final outcome

This matters because local execution needs both action logs and permission logs.

## UI requirements

The UI should clearly explain:

- what Desktop Commander can access
- which paths are allowed
- which actions require approval
- what happened during the last run
- why an action was blocked

The permission UI should feel operational and transparent, not technical for its own sake.[cite:381]

## Recommendation

Desktop Commander should launch with a conservative permission model: read-heavy defaults, strong path allowlists, approval-gated writes and executes, blocked restricted actions, and full logging of both actions and policy decisions.[cite:131][cite:389] That gives FlowAgent real capability while preserving the trust model needed for a local operator system.[cite:312][cite:332]
