---
title: Kickoff 3.2 is out!
---

![Kickoff 3.2](logo-3.2.svg)

The [latest version](https://github.com/consolesplayingconsoles/dc-decomp-kickoff/tree/v3.2) of dc-decomp-kickoff is out, and it's a special one: more than ever, it's shaped by the people using it.

Thanks to developers who took a kickoff all the way to a matching decomp, we know a kickoff project can get there with the right tooling and effort.

This version lays the foundation for upcoming versions to add better tools for matching decomps:

1. **The kickoff now supports multiple compilers** for matching and equivalence-based decomps. Each part of a game is built and checked with the compiler and options that made it, CodeWarrior included.
2. **It introduces [dc-sdk-decomp-guide](https://github.com/consolesplayingconsoles/dc-sdk-decomp-guide)**, an index of work on Dreamcast SDK code, with a guide for your agent and a rules engine that detects the compiler and options from the game's own code.

This version also improves the Linux port (**A. Native ports**), started from [Subarasheese](https://github.com/Subarasheese)'s Power Stone decomp, with contributions from TimeLincoln and MatyMeatBoy, and pivots the project towards supporting multiple ports: one shared runtime, with a folder for each target architecture.

The other decomp-based projects also bring new scaffolding: **B. Game mods** start from a sample mod that builds the base game in every new decomp, **C. Optimizations** are built as mods of the game's own code, and **D. Language translations** need neither C nor a Katana SDK.

[![What changed in 3.2, step by step](flow-3.2.svg)](flow-3.2.svg)

**Contributions**
- **[TimeLincoln](https://github.com/TimeLincoln):** functions without C translated when the port is built, stack arguments passed correctly, the SH-4's second register bank, nested interrupts and the MMU's video memory windows.
- **[FrescoFlacko](https://github.com/FrescoFlacko):** how each file's compiler is chosen, from their matching decomps.
- **[MatyMeatBoy](https://github.com/MatyMeatBoy):** port textures refreshed whenever any byte changes, found and fixed in Virtua Tennis.

**Acknowledgements**
- **[Pimentoso](https://github.com/Pimentoso):** reported that the ports' shared runtime only compiled on x86.
- **[TimeLincoln](https://github.com/TimeLincoln):** reported functions whose callers read a register they leave behind, now caught in step 5.
- **[encounter](https://github.com/encounter):** mwccwrap, which runs CodeWarrior's compiler from the command line.
- **[reshaped](https://github.com/reshaped):** the SuperH support in mwccwrap, from their Jet Set Radio decomp.
- **[decomp.me](https://decomp.me):** the compiler archive that lets a finished decomp build without an SDK.

**What to expect from 3.3**

New matching decomp tools and ports to multiple target architectures, with the Intel Mac, Apple Silicon Mac and Windows port tools already in progress. Both will be built together with kickoff users, from the experience of their own decomps and ports.

If the kickoff has helped you with your decomp and you want to bring what you learned back to it, to help future projects, please reach out.

[DC Decomp Kickoff](../tools/dc-decomp-kickoff/)
[DC SDK Decomp Guide](../tools/dc-sdk-decomp-guide/)

[Power Stone (matching)](https://github.com/FrescoFlacko/power-stone)
[Power Stone 2 (matching)](https://github.com/FrescoFlacko/power-stone-2)
