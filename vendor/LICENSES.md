# Third-Party Vendor Libraries

Twixie vendors browser-ready ES module builds of the following open-source libraries so the application runs offline and on static GitHub Pages without a build step.

| Library | Version | License | Purpose | Source |
| --- | --- | --- | --- | --- |
| `three` (`three.module.js`, `three.core.js`, `OrbitControls.js`) | 0.187.0 | MIT (`vendor/three/LICENSE`) | WebGL 3D mesh and material viewport | https://threejs.org/ |
| `fflate` (`fflate.js`) | 0.8.3 | MIT (`vendor/fflate.LICENSE`) | Streaming/in-memory ZIP archive generation for multi-asset export | https://github.com/101arrowz/fflate |
| `lzma` (`lzma-decoder.js`, derived from `src/lzma-d.js`) | 2.3.2 | MIT (`vendor/lzma.LICENSE`) | LZMA1 decompression for UnityFS / UnityWeb / UnityRaw bundles | https://github.com/nmrugg/LZMA-JS |
| `spine-player` (`spine/3.8/spine-player.js`, `spine/3.8/spine-player.css`) | 3.8 | Spine Runtimes License (`vendor/spine/3.8/LICENSE`) | On-demand Spine 3.8 skeleton playback | https://esotericsoftware.com/spine-runtimes-license |
