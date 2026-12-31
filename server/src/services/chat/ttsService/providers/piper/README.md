# Piper

The installer pins Piper and its voice models and retains each model card.
The worker loads the default model at startup and others on first use, keeps
the two most recently used loaded, and emits PCM as each sentence is synthesized.
The catalog exposes voice, speaker (multi-speaker models), duration, synthesis
variation, and timing variation.
