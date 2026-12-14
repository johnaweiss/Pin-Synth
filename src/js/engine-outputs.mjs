// Stereo outputs of the patch-matrix worklet.
export const OutputStageOutput = 0; // Speaker and diagnostic mix after reverb.
export const SynthOutput = 1; // Dry signal for the oscilloscope.
// The shared stage keeps this delay when bypassed to preserve sample alignment.
export const OUTPUT_CLIP_LOOKAHEAD_FRAMES = 8;
