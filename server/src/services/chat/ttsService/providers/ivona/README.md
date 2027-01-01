# IVONA

IVONA 2 SAPI5 voices from the [goanimate-voice-archive](https://archive.org/download/goanimate-voice-archive/IVONA%20Voices/)
running under Wine. The provider installs all 15 voices from the archive:
Amy, Brian, Emma, Eric, Ivy, Jennifer, Joey, Justin, Kendra, Kimberly,
Miguel, Nicole, Penélope, Russell, and Salli. The voice catalog is generated
from the registered SAPI tokens during installation.

The build compiles the native x86 SAPI5 worker with MinGW, installs the voice
packages silently into a shared Wine prefix, and replaces the x86 voice engine
with the archive's patched `ivona_sapi5_voice_v1.6.60.dll`. Because
`Justin.exe` installs the newer 1.6.70 engine, the installer applies the same
binary patch to that engine after checking its code bytes. Every installer and
the archived DLL are verified against the pinned SHA-256 sums in
`voices.sha256` before installation. Xvfb is used only while the NSIS
installers run; synthesis is headless.

Each playback destination gets a warm primary and spare worker through
`createWorker`. The helper keeps the default voice engine initialized and
streams PCM16 mono 22050 Hz chunks from the SAPI synthesis callback as they
are produced. Canceling a stream kills that destination's Wine worker without
affecting other destinations.

The **Voice** option selects one of the installed voices. **Speaking rate** uses
SAPI5's `-10` to `10` range (`0` is the voice default). The shared PCM decoder
resamples the mono 22.05 kHz output for playback. Calibration gains were
measured at the shared decoder output in mono 48 kHz for all installed voices
using phrases in each voice's language.

**Licensing.** The IVONA voice packages are proprietary and include their own
EULA. The installer copies `License.txt` and `acknowledgements.txt` into the
provider directory. Check IVONA's redistribution terms before distributing a
built server image.
