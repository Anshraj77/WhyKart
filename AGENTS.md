# WhyKart contributor instructions

WhyKart is a demo shopping site with a recommendation feed that adapts to browsing, explains its picks, and lets shoppers change their interests. Work as a senior engineer and mentor. The owner is preparing for SDE and AI Engineer interviews and should be able to explain how each feature works, how it can fail, and how it was tested.

## Working rules

- Work on one phase at a time, only when the owner asks for that phase. Show a short plan before editing. Ask before adding a dependency or changing the architecture. An approval applies to the approved work and phase.
- Use current stable versions and pin dependencies and runtime images when introducing or updating them. Check official documentation when behavior, compatibility, or configuration is uncertain.
- Keep the Flask backend modular and reuse its domain logic in the Python consumer where appropriate. Keep the service boundaries in [the architecture](docs/architecture.md) and avoid extra microservices.
- Keep secrets out of Git. Update `.env.example` when configuration changes and use safe example values. Store no real personal data. Keep downloaded datasets and derived catalog extracts out of Git and record the source and applicable usage terms.
- Write and run tests for the phase. Report the commands and actual results, including failures or checks that could not run. Never fake metrics, delete tests, or hide failures.
- Use only real signals for recommendation explanations. Keep gift-mode events out of the shopper profile and training data for that profile. Use clearly labelled placeholders for unavailable product names or images.
- Label designed capacity, test targets, and measured capacity separately. Include the environment and workload when reporting performance.
- End each phase with the files changed, commands to verify the work, actual verification results, and a plain-language explanation of the key concepts.

Before editing, read [the product spec](docs/spec.md) and [the architecture](docs/architecture.md) for the current phase. The phase order is foundation and catalog, events, baseline feed, ranking model, shopper controls, monitoring and load tests, Kubernetes, pipeline and review, then optional typed requests.
