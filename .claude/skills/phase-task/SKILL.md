---
name: phase-task
description: Run a CaseLens task in approved steps (audit and proposal, decisions by ID, implementation of only what was approved, report).
disable-model-invocation: true
---

Task: $ARGUMENTS

## Step 1: audit and propose

1. Read the decisions and code the task touches. Change no application code.
2. Report what you found with evidence, contradictions with recorded decisions, a design, risks and what you could not check.
3. List the decisions you need, numbered, each with options, their cost and a recommendation.
4. Stop and wait for the owner.

## Step 2: implement

1. Implement only what was approved, by ID. Create no ADR or amendment that wasn't approved, except one that records an explicit owner instruction (`record-decision`).
2. If an assumption proves wrong or a decision turns out to be impossible, stop that part and report the evidence. Don't substitute your own choice.
3. Verify with the `verify-change` skill.

## Report

One line with the outcome. Then the files created and modified, the decisions applied, validation results with commands, "Not proven locally", outstanding decisions, manual steps for the owner, and the commit plan (`commit-plan` skill).
