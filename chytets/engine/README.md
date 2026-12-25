# ZONOS3-Mini

Prebuilt in-browser engine from https://github.com/Zyphra/zonos3-mini, commit 9d9dfaae33f8b8303f22966e7b047fb976f261b2, folder `studio/dist/web-engine`. MIT License, Copyright (c) 2026 Zyphra, Inc. (see LICENSE and NOTICE).

Two changes: `engine.js` and `worker.js` no longer download the default voices, which this app does not use.

The model weights (Apache 2.0) are not here: the engine downloads them from https://huggingface.co/Zyphra/ZONOS3-Mini on first use.
