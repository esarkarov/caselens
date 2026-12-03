---
name: test
description: Add or fix tests for the named behaviour and run them.
argument-hint: '[behaviour, file or failing test]'
disable-model-invocation: true
---

Test: $ARGUMENTS (when empty, the behaviour of the uncommitted change)

Choose levels and write the tests with the `testing-strategy` skill. Show each new test failing without its behaviour. Run the narrowest command that covers them, then the checks `verify-change` lists for what you touched. Report product defects you find; fix them only if asked.
