---
name: dependency-check
description: Evaluate a proposed or existing dependency without installing anything.
argument-hint: '<package or tool>'
disable-model-invocation: true
---

Dependency: $ARGUMENTS

Evaluate it with the `dependency-evaluation` skill. Change no manifest, lockfile or setting, and install nothing. Report a recommendation for the owner. After approval, `add-dependency` covers the commands.
