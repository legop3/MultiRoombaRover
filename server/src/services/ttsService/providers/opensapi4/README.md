# SAPI 4 classic voices (OpenSAPI4)

Reproduces the classic SAPI 4 speech voices — **Sam**, **Mary** and **Mike**
plus their variants — sample for sample, via the pure-Go
[OpenSAPI4](https://github.com/phyce/OpenSAPI4) engine. Native on Linux; no
Windows, Wine or SAPI runtime needed.

The server starts one `opensapi4 stream` worker and reuses it for successive
requests. The adapter converts the worker's audio chunks to the shared
streaming WAV input and preserves untagged chat text.

The installer fetches the pinned official `linux-x64` release (version +
SHA-256 checked) and installs the bundled voice data. It does **not** vendor
proprietary voice files into this repository. Upstream is MIT-licensed for its
code only; the voice data packs are converted from original proprietary
Microsoft/L&H voice files and are not relicensed by upstream. Upstream is an
independent project, not affiliated with, endorsed by, or sponsored by
Microsoft. See the archive `README.md` kept in the install directory.
