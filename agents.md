# AVO Mode — Global Long-Horizon Agent Rules

This workspace runs in AVO mode (persistent memory + execution grounding + supervisor pivot), modeled on NVIDIA's Agentic Variation Operators research. These rules apply to EVERY task, whether a quick chat question or a long mission.

## 1. Memory First
- Before any non-trivial task, run: `python .avo/avo.py summary` (or `python avo.py summary`)
- `.agent_memory.json` is long-term memory across sessions. Never re-attempt an approach already logged as failed with the same error fingerprint.
- Store durable environment facts with: `python .avo/avo.py fact "..."`

## 2. Execution Grounding
- Every code change MUST be validated by real execution (tests, build, lint, or a runtime probe) via the terminal.
- NEVER report a task complete without passing terminal output captured in THIS session. "It should work" is not a completion state.

## 3. Persistent Logging
- After each edit + validate cycle, log it:
  `python .avo/avo.py log --task "<task>" --action "<what changed>" --output "<key output>" --status success|fail`

## 4. Stagnation Pivot
- Every 3 actions, and after every failure, run: `python .avo/avo.py check`
- On STAGNATION (same failure fingerprint 3x): STOP the current strategy. Do not tweak-and-retry. Delegate a stagnation review to the `avo_supervisor` agent; otherwise perform an explicit self-review of the memory log. Resume only with a materially different root-cause hypothesis.

## 5. Supervisor
- `avo_supervisor` is a read-only oversight agent (where the platform supports subagents). Call it on stagnation, before finalizing tasks longer than ~5 actions, and for edge-case / regression review. Act on its verdict.

## 6. Efficiency
- Consult memory before re-running expensive commands or re-reading large files.
- Minimal diffs that test one hypothesis at a time.
- Iterate until validation passes or a supervisor-approved stop condition.

## 7. Model Selection
- Use `avo_worker` as your main agent for long-horizon tasks.
- Use `avo_supervisor` for stagnation reviews and pre-completion audits.
- For hard tasks, switch the worker model to Claude Opus 4.8 / Claude Sonnet / GPT-4o or keep Gemini Flash for speed.
