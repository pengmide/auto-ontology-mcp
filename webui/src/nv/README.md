# Code from NVIDIA Auto Ontology

`components/explorationPage/graph/{GraphCanvas.tsx,NodeSquareProgram.ts,nodeTypeColors.ts}` and
`common/icons/svg/*.svg` are copied unchanged from NVIDIA Auto Ontology
(https://github.com/NVIDIA/auto-ontology, `frontend/`, commit 1ecfbc47),
Copyright (c) 2024-2026 NVIDIA CORPORATION & AFFILIATES, licensed under the Apache License 2.0
(see the SPDX headers in each file). The rest of this folder (`common/icons/Icon.tsx`,
`common/icons/index.ts`, `enums/`, `types/`) are small stand-ins for the NVIDIA modules those
files import, written for this project, so the copied files compile without the rest of
NVIDIA's frontend. Keep the copied files unchanged so they can be refreshed from upstream.
