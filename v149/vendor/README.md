# oscilloscope 1.3.0
Original source: https://github.com/mathiasvr/audio-oscilloscope/blob/51b95266a7c37348e345ee75304d0807bdbcf595/src/index.js
MIT license: oscilloscope-LICENSE.
Pin Synth adds stereo observation, adaptive trigger windows, exact hold memory, display gain and optional float samples to prevent low-amplitude quantization. The original alternate-record drawing strategy is restored for dense Float32 windows; sample-resolved zoom uses every real sample. The native library implementation does not call the other scope renderers. The upstream byte-buffer API remains available.

msgpackr 2.1.4: browser build (index-no-eval.min.js), MIT license; https://github.com/kriszyp/msgpackr. No network dependency or runtime code generation.
