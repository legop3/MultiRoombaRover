"""Keep the newest mono PCM when the ALSA process falls behind."""

import fcntl
import os
import selectors
import select

# 16 kHz mono PCM16. These are limits, never startup fill targets.
# Allow short bursts and trim back toward live only when the sink cannot
# keep up and the pending audio exceeds the high-water mark.
MAX_BYTES = 7680  # 240 ms
CATCH_UP_BYTES = 1280  # 40 ms
WRITE_BYTES = 640  # one ALSA period, 20 ms
INPUT = 0
OUTPUT = 1


def main():
    # Linux wakes EPOLLOUT on a one-page pipe once its only buffer is free.
    # This prevents the pipe to aplay from becoming a second playback queue.
    fcntl.fcntl(OUTPUT, fcntl.F_SETPIPE_SZ, os.sysconf("SC_PAGESIZE"))
    os.set_blocking(INPUT, False)
    os.set_blocking(OUTPUT, False)
    pending = bytearray()
    input_open = True
    with selectors.DefaultSelector() as selector:
        selector.register(INPUT, selectors.EVENT_READ)
        while input_open or len(pending) >= 2:
            output_ready = len(pending) >= 2
            if output_ready:
                selector.register(OUTPUT, selectors.EVENT_WRITE)

            ready = {key.fd for key, _ in selector.select()}
            if output_ready:
                selector.unregister(OUTPUT)
            if OUTPUT in ready:
                write_available(pending)
            if INPUT in ready:
                try:
                    audio = os.read(INPUT, 4096)
                except BlockingIOError:
                    continue
                if not audio:
                    selector.unregister(INPUT)
                    input_open = False
                    continue
                pending.extend(audio)
                # Give ALSA the chance to accept fresh PCM even if the
                # readiness event arrived before we had audio to write.
                write_available(pending)
                if len(pending) > MAX_BYTES:
                    discard = (len(pending) - CATCH_UP_BYTES) & ~1
                    del pending[:discard]


def write_available(pending):
    size = min(len(pending) & ~1, WRITE_BYTES)
    if not size or not select.select([], [OUTPUT], [], 0)[1]:
        return
    try:
        count = os.write(OUTPUT, pending[:size])
    except BlockingIOError:
        return
    del pending[:count]


if __name__ == "__main__":
    try:
        main()
    except BrokenPipeError:
        # aplay closed the pipe. Let the profile supervisor restart the chain.
        raise SystemExit(1)
