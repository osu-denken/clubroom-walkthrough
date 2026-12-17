# AGENTS.md

- Start with [docs](docs/README.md), relevant [handoff](docs/HANDOFF.md), code and tests. Treat historical choices as revisable evidence, not immutable requirements.
- Prefer standard APIs, existing modules and suitable maintained libraries; verify identity, version, license and distribution before adding dependencies. Fix root causes; document and test justified fallback paths. Use licensed assets and record attribution.
- Keep room geometry and placement in rooms/, room-specific behavior in plugins/, and general engine behavior in the shared engine. Reuse plugin APIs rather than forking core logic. Preserve room fidelity, public URLs, saved data, and multiplayer compatibility. Verify against pinned dependencies, not only neighboring local checkouts.
- Define observable acceptance criteria. Run appropriate tests/build and inspect CI; distinguish simulated browser tests, real devices and user studies. Measure frame time, draw calls, startup, transfer and memory before claiming performance improvements. Do not weaken tests to make CI pass.
- Use [knowledge](docs/knowledge/README.md) on demand. Prefer concise diffs, searches and focused logs. Keep secrets, personal details and unrelated project identifiers out of shared docs. Record decisions and results once; update handoff at meaningful checkpoints.
