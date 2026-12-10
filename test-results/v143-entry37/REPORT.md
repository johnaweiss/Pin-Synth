# v143 entry 37 test results

Branch: `test-results/v144-playwright-20261210-223526`
Folder: `test-results/v143-entry37/`
Commits: fb80dea (v143, CUR) and its parent 9fb644b (v142, PREV)
Setup: Node v22.23.5, Playwright 1.65.2, CHROMIUM_PATH=/usr/bin/google-chrome (Google Chrome for Testing 158.0.8127.88); each run once.

## 1. `PREVIOUS_APP_ROOT=/tmp/v142 node tests/project-storage.cjs`

Exit code: 0
Output: `project-storage.log`

PASS/FAIL/ERR/RESULT lines (5), verbatim:

```
PASS fresh binary storage ignores old app data
PASS real v142 to v143 reload retains project files, catalog and working selection
PASS shared blank Save As, binary project export with editor state and undo
PASS unchanged project save retains file, reimport restores workspace and undo, patch/sequence MessagePack exports
PASS long-press rename, hidden row deferral, switching and reload preserve new-format data and undo
```

## 2. `node tests/list-layout.cjs`

Exit code: 0
Output: `list-layout.log`

PASS/FAIL/ERR/RESULT lines (16), verbatim:

```
PASS actual main menu navigation, constrained resize and move-only top grip
PASS repeated instrument adds, shared close and outside dismissal
PASS Pin and Source ownership, mixed fields, individual edits, restored multi-selection and header center readouts
PASS output connection and Master/Random editor ownership, compact shared Output sliders
PASS saved-patch-pane 500 saved-patch-list: 202px
PASS saved-patch-pane 700 saved-patch-list: 402px
PASS saved-patch-pane 550 saved-patch-list: 252px
PASS envelope-profile-dialog 500 envelope-profile-list: 252px
PASS envelope-profile-dialog 700 envelope-profile-list: 452px
PASS envelope-profile-dialog 550 envelope-profile-list: 302px
PASS sequence-more 500 saved-sequence-list: 214px
PASS sequence-more 700 saved-sequence-list: 414px
PASS sequence-more 550 saved-sequence-list: 264px
PASS step-pane 500 step-patch-list: 42px, step-random-group: 4px
PASS step-pane 700 step-patch-list: 242px, step-random-group: 204px
PASS step-pane 550 step-patch-list: 92px, step-random-group: 54px
```

## 3. `SCREENSHOT_DIR=/tmp/claude-0/s/695442131613/scratchpad/v143/out/screens WORKLOADS=sine TRIALS=1 DPR=2 EQUAL_FPS=1 node tests/scope-benchmark.cjs /tmp/v143c/v143 v143-sine`

Exit code: 0
Output: `scope-benchmark.log`

PASS/FAIL/ERR/RESULT lines (3), verbatim:

```
RESULT {"target":"v143-sine","trial":1,"workload":"sine","mode":"original","cap":true,"resolution":"default","targetFps":20,"dpr":2,"skippedUpdates":0,"lateP95":0.5999999999978627,"lateMax":1.400000000000773,"submitLateP95":0.7999999999985903,"frames":44,"fps":19.944698789719396,"drawP50":0.2000000000007276,"drawP95":0.3999999999978172,"frameP95":50.100000000000136,"jsDrawMs":10.999999999970896,"mainCpuMs":194.97500000000002,"processCpuPct":19.49141018086214,"heapBytes":1734548,"backingStorageBytes":431056,"pssKiB":323818,"typedBytes":19072,"width":1280,"height":480,"fft":2048,"maxLoopGap":11.200000000000728,"longCount":0,"trigger":"20 draw fps / 20 target · 1280×480 px · 48 kHz · 2048 samples · L locked · R locked","range":"L ±0.8 · R ±0.8 · 7 ms","beatStart":{"blocks":192,"gaps":1,"samples":49152,"peak":0.800000011920929,"frame":25984},"beatEnd":{"blocks":1024,"gaps":1,"samples":262144,"peak":0.800000011920929,"frame":132480}}
RESULT {"target":"v143-sine","trial":1,"workload":"sine","mode":"vanilla","cap":true,"resolution":"default","targetFps":20,"dpr":2,"skippedUpdates":0,"lateP95":0.599999999999909,"lateMax":0.599999999999909,"submitLateP95":0.8000000000006366,"frames":44,"fps":19.96370235934664,"drawP50":0.2000000000007276,"drawP95":0.3000000000029104,"frameP95":50.100000000000364,"jsDrawMs":9.100000000056752,"mainCpuMs":189.36200000000002,"processCpuPct":17.695099818511796,"heapBytes":1732372,"backingStorageBytes":431044,"pssKiB":328428,"typedBytes":19072,"width":1280,"height":480,"fft":2048,"maxLoopGap":13.400000000001455,"longCount":0,"trigger":"20 draw fps / 20 target · 1280×480 px · 48 kHz · 2048 samples · L locked · R locked","range":"L ±0.8 · R ±0.8 · 7 ms","beatStart":{"blocks":192,"gaps":1,"samples":49152,"peak":0.800000011920929,"frame":25984},"beatEnd":{"blocks":1024,"gaps":1,"samples":262144,"peak":0.800000011920929,"frame":132480}}
RESULT {"target":"v143-sine","trial":1,"workload":"sine","mode":"library","cap":true,"resolution":"default","targetFps":20,"dpr":2,"skippedUpdates":0,"lateP95":0.40000000000281943,"lateMax":0.4000000000029331,"submitLateP95":0.6000000000000227,"frames":44,"fps":19.97367106995323,"drawP50":0.20000000000436557,"drawP95":0.3000000000029104,"frameP95":50.100000000000364,"jsDrawMs":9.000000000021828,"mainCpuMs":189.32900000000004,"processCpuPct":17.703935721094904,"heapBytes":1736720,"backingStorageBytes":431044,"pssKiB":327848,"typedBytes":19072,"width":1280,"height":480,"fft":2048,"maxLoopGap":12,"longCount":0,"trigger":"20 draw fps / 20 target · 1280×480 px · 48 kHz · 2048 samples · L locked · R locked","range":"L ±0.8 · R ±0.8 · 7 ms","beatStart":{"blocks":192,"gaps":1,"samples":49152,"peak":0.800000011920929,"frame":25984},"beatEnd":{"blocks":1024,"gaps":1,"samples":262144,"peak":0.800000011920929,"frame":132480}}
```

Screenshots (unmodified): `screens/sine-library-1.png`, `screens/sine-original-1.png`, `screens/sine-vanilla-1.png`.
Observation: sine-vanilla-1.png and sine-library-1.png are byte-identical (same SHA-256); sine-original-1.png differs.
