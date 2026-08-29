# Antigravity AVO Protocol (Always Active)

## System Directive: Autonomous Validation & Memory
For every task in this project, Antigravity MUST operate under the AVO Protocol:

1. **Check Memory**: Read `.agent_memory.json` or run `python .avo/avo.py summary` (or `python avo.py summary`) to load past attempts and known dead ends before modifying files.
2. **Ground Changes**: Execute real terminal commands (tests, builds, lints) to verify changes.
3. **Log Outcomes**: Use `python .avo/avo.py log` for key attempts and `python .avo/avo.py fact` to persist verified truths.
4. **Halt Loops**: If an error repeats, execute `python .avo/avo.py check`. When stagnation is detected, immediately pivot to a fundamentally different implementation approach or invoke `avo_supervisor`.
