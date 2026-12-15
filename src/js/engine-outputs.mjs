// Stereo outputs of the patch-matrix worklet.
export const OutputStageOutput = 0; // Speaker and diagnostic mix after reverb.
export const SynthOutput = 1; // Dry observation signal.
// Both clip settings use the same delay, scaled with the device rate.
export const outputClipLookaheadFrames=rate=>Math.ceil(rate*512/48000);
