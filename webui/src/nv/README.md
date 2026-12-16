# Code from NVIDIA Auto Ontology

`components/explorationPage/graph/{GraphCanvas.tsx,NodeSquareProgram.ts,nodeTypeColors.ts}` and
`common/icons/svg/*.svg` are copied from NVIDIA Auto Ontology
(https://github.com/NVIDIA/auto-ontology, `frontend/`, commit 1ecfbc47),
Copyright (c) 2024-2026 NVIDIA CORPORATION & AFFILIATES, licensed under the Apache License 2.0
(see the SPDX headers in each file). The rest of this folder (`common/icons/Icon.tsx`,
`common/icons/index.ts`, `enums/`, `types/`) are small stand-ins for the NVIDIA modules those
files import, written for this project, so the copied files compile without the rest of
NVIDIA's frontend. Keep local adaptations small so the files can be refreshed from upstream.

The viewer orchestrates expansion, search, filters, hover previews and selected-edge highlighting
in `src/pages/Explore.tsx`, using the canvas controller API. This integration does not add the
reference application's query lineage or recursive column/SQL expansion workflows.

Local adaptation in `GraphCanvas.tsx`: expansions release the frozen bounding box while the
force layout settles. This keeps a large attribute expansion visible when the base graph
contains only a few concepts. Existing drag behavior and the final frozen extent are retained.
