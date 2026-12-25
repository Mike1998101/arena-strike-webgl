# Arena Strike - WebGL (single-player with bots)

A Unity WebGL build of Arena Strike (Unity 6000.6.11f1, Netcode for Entities). The game runs fully in the browser:
the server and the client live in the same page and talk over the in-memory IPC driver, so there is no Relay,
no sessions and no network. Press "Create or Join Session" to start a local match against bots.

## Serve it
It is a folder of static files (index.html, Build/*, StreamingAssets/*, TemplateData/*). Any static web server works:

    python -m http.server 8099

then open http://localhost:8099/index.html . It was built with Gzip + decompression fallback, so it also works on
hosts that cannot send Content-Encoding headers. First load downloads about 240 MB, then the browser caches it.
Needs a desktop browser with WebGL2; phone browsers may be too slow or run out of memory.

## What is in the repo
- index.html, Build/, StreamingAssets/, TemplateData/  - the built game
- _source_changes/  - the Unity project files changed for WebGL (copy them over the Assets of the Arena Strike project):
  - WebGLBuild.cs (Assets/Editor) - build script: Mobile URP asset, gzip, full exception support
  - EntityDriverConstructor.cs, GhostBridgeBootstrap.cs, GameManager.cs - IPC-only drivers and "every start button hosts a local game" under UNITY_WEBGL
- Full project source: https://github.com/Mike1998101/arena-strike (private)

## Rebuild
    Unity.exe -batchmode -nographics -quit -projectPath <project> -buildTarget WebGL -executeMethod WebGLBuild.Build -logFile web_build.log

(about 1 to 1.5 hours; needs the Web Build Support module installed in Unity Hub)

## Known limits
- Single player only. Online multiplayer would need a different design (relay server), see the project notes.
- VFX Graph effects (plasma hit sparks) and the voxel shader are not supported on WebGL, so those effects are missing.
- Audio starts after the first click (browser rule).
