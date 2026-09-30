# 0004 — The scrubbed environment keeps the machine's TLS trust

**Status:** accepted (M1)

## Context

ADR 0002 builds each child's environment from nothing. The M1 acceptance run
then failed at `npm install`:

```
npm error code UNABLE_TO_VERIFY_LEAF_SIGNATURE
npm error request to https://registry.npmjs.org/vite failed,
  reason: unable to verify the first certificate
```

This machine runs antivirus that terminates TLS and re-signs with its own root
certificate. The daemon already deals with it — `daemon/.npmrc` sets
`node-options=--use-system-ca`, which is also why CI is pinned to Node 24, since
Node 20 refuses that flag from `NODE_OPTIONS`. A child started with a bare
environment inherits none of that and cannot reach the registry at all.

The failure is worse than it looks: it reads as a network fault, so the
recommended fix from a model would be to retry, or to disable certificate
checking.

## Decision

Two variables survive scrubbing: `NODE_EXTRA_CA_CERTS`, passed through when the
daemon has it, and `NODE_OPTIONS=--use-system-ca`, set when the running Node
accepts it (22.15+, 23.8+, 24+ — guarded, because setting it on Node 20 makes
every command exit before it runs).

Neither carries a credential. Both say "trust the certificate store this machine
already trusts", which is a property of the machine rather than a secret, and
without them a build can never install a dependency here.

`NODE_TLS_REJECT_UNAUTHORIZED=0` is not used and must not be. It would fix the
same symptom by disabling verification, which is the thing the certificate store
exists to do properly.

## Consequences

- `NODE_OPTIONS` reaches every Node process a build starts, including Vite. That
  is the same thing the daemon does to itself.
- A machine with no interception is unaffected: `--use-system-ca` changes nothing
  when the chain already verifies.
- The guard is version-sensitive and tested, because getting it wrong breaks
  every command rather than one.
