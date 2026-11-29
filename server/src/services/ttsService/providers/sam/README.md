# Software Automatic Mouth

The standard server image installs SAM from a pinned upstream revision.
The upstream port has no explicit redistribution license. Its README is
included alongside the installed renderer.

SAM's renderer supplies audio after rendering a phrase in memory. The adapter
splits long messages into phrases and emits PCM through the normal stream
without writing an audio file.
