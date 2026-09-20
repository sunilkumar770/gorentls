# AVO Mode — Global Long-Horizon Agent Rules

This workspace runs in AVO mode (persistent memory + execution grounding + supervisor pivot), modeled on NVIDIA's Agentic Variation Operators research and DeepSeek Harness (DSH) hybrid architecture.

## 1. Memory First
- Before any non-trivial task, run: `python .avo/avo.py summary` (or `python avo.py summary`)
- `.agent_memory.json` is long-term memory across sessions. Never re-attempt an approach already logged as failed with the same error fingerprint.
- Store durable environment facts with: `python .avo/avo.py fact "..."`

## 2. Execution Grounding
- Every code change MUST be validated by real execution (tests, build, lint, or a runtime probe) via the terminal or `dsh` runtime.
- NEVER report a task complete without passing terminal output captured in THIS session. "It should work" is not a completion state.

## 3. Persistent Logging
- After each edit + validate cycle, log it:
  `python .avo/avo.py log --task "<task>" --action "<what changed>" --output "<key output>" --status success|fail`

## 4. Stagnation Pivot
- Every 3 actions, and after every failure, run: `python .avo/avo.py check`
- On STAGNATION (same failure fingerprint 3x): STOP the current strategy. Do not tweak-and-retry. Delegate a stagnation review to the `avo_supervisor` agent; otherwise perform an explicit self-review of the memory log. Resume only with a materially different root-cause hypothesis.

## 5. Supervisor & DSH Hybrid Integration
- `avo_supervisor` acts as macro state optimizer; `dsh` acts as micro tool execution engine.
- Run `python hybrid_engine.py "<task>"` for full hybrid orchestration.
