# ZONOS3-Mini

Prebuilt in-browser engine from https://github.com/Zyphra/zonos3-mini, commit 9d9dfaae33f8b8303f22966e7b047fb976f261b2, folder `studio/dist/web-engine`. MIT License, Copyright (c) 2026 Zyphra, Inc. (see LICENSE and NOTICE).

Changes: `engine.js` and `worker.js` no longer download the default voices, which this app does not use, and `worker.js` also posts WebGPU errors to a BroadcastChannel so the page can show them.

`exact.js` is built from the TypeScript sources in `servers/web/src` (reference encoder and its teacher): the same computation, reorganised to keep only a few layers in GPU memory at a time.

The model weights (Apache 2.0) are not here: the engine downloads them from https://huggingface.co/Zyphra/ZONOS3-Mini on first use.
