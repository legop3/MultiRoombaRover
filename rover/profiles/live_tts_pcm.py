"""Keep the newest mono PCM when the ALSA process falls behind."""

import fcntl
import os
import selectors

# 40 ms of 16 kHz mono PCM16. Start writing as soon as a sample is available.
MAX_BYTES = 1280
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

            # Drain input first when both ends are ready. That keeps stale
            # samples out of the playback pipe when a network burst arrives.
            ready = {key.fd for key, _ in selector.select()}
            if output_ready:
                selector.unregister(OUTPUT)
            if INPUT in ready:
                while True:
                    try:
                        audio = os.read(INPUT, 4096)
                    except BlockingIOError:
                        break
                    if not audio:
                        selector.unregister(INPUT)
                        input_open = False
                        break
                    pending.extend(audio)
                    discard = (len(pending) - MAX_BYTES) & ~1
                    if discard > 0:
                        del pending[:discard]
            if OUTPUT in ready:
                try:
                    count = os.write(OUTPUT, pending[:len(pending) & ~1])
                except BlockingIOError:
                    continue
                del pending[:count]


if __name__ == "__main__":
    try:
        main()
    except BrokenPipeError:
        # aplay closed the pipe. Let the profile supervisor restart the chain.
        raise SystemExit(1)
