# MBROLA

The installer builds the pinned [MBROLA](https://github.com/numediart/MBROLA)
engine and fetches the diphone databases named by the system eSpeak's MBROLA
voice definitions from the pinned [MBROLA-voices](https://github.com/numediart/MBROLA-voices)
revision. eSpeak converts text to phonemes and drives `mbrola`.

A private eSpeak data directory links the system eSpeak data and adds the
databases. The `-en` voices read English through a foreign database. eSpeak
falls back to its own synthesizer when a database is missing, so the catalog
lists only voices whose database is installed and that produced audio.

Most databases are licensed for non-commercial use; each database's terms are
in the installed `licenses` directory.
