"""Forward fresh decoded TTS frames to the rover's ALSA playback pipe."""

from collections import deque
import fcntl
import os
import re
import select
import selectors
import subprocess
import sys
import time

MAX_BYTES = 7680  # 240 ms of mono PCM16
CATCH_UP_BYTES = 1280  # 40 ms
WRITE_BYTES = 640  # one ALSA period, 20 ms
MAX_AGE = 0.35
STALE_RECONNECT = 0.6
FRAME = re.compile(rb'Parsed_ashowinfo_\d+ .*?\bn:(\d+) pts:-?\d+ pts_time:(\S+).*?nb_samples:(\d+)')


def relay(audio, diagnostics, output=1):
    # A one-page pipe reports writable once its only buffer is free.
    fcntl.fcntl(output, fcntl.F_SETPIPE_SZ, os.sysconf("SC_PAGESIZE"))
    for fd in (audio, diagnostics, output):
        os.set_blocking(fd, False)

    raw = bytearray()
    lines = bytearray()
    frames = deque()
    pending = deque()
    pending_bytes = 0
    next_frame = 0
    offset = None
    stale_since = None

    with selectors.DefaultSelector() as selector:
        selector.register(audio, selectors.EVENT_READ)
        selector.register(diagnostics, selectors.EVENT_READ)
        while selector.get_map() or pending:
            if pending:
                selector.register(output, selectors.EVENT_WRITE)
            ready = {key.fd for key, _ in selector.select(timeout=5)}
            if pending:
                selector.unregister(output)
            if not ready:
                raise RuntimeError("Timed out waiting for TTS audio")

            for fd in (diagnostics, audio):
                if fd not in ready:
                    continue
                try:
                    chunk = os.read(fd, 8192)
                except BlockingIOError:
                    continue
                if not chunk:
                    selector.unregister(fd)
                    continue
                if fd == audio:
                    raw.extend(chunk)
                    continue
                lines.extend(chunk)
                while (newline := lines.find(b"\n")) >= 0:
                    line = bytes(lines[:newline])
                    del lines[:newline + 1]
                    match = FRAME.search(line)
                    if match:
                        number, pts, samples = match.groups()
                        if int(number) != next_frame:
                            raise RuntimeError("TTS frame timestamps lost synchronization")
                        next_frame += 1
                        frames.append((float(pts), int(samples) * 2))
                    elif any(level in line for level in (b"[warning]", b"[error]", b"[fatal]")):
                        print(line.decode(errors="replace"), file=sys.stderr)

            while frames and len(raw) >= frames[0][1]:
                pts, size = frames.popleft()
                pcm = bytes(raw[:size])
                del raw[:size]
                now = time.monotonic()
                # Each RTSP subscription starts at the live publisher. RTP
                # media time then advances independently of local receipt.
                # Refine the anchor only toward earlier arrival; scheduling
                # stalls must never move the live edge back with the backlog.
                observed = now - pts
                offset = observed if offset is None else min(offset, observed)
                expires = offset + pts + MAX_AGE
                if now > expires:
                    stale_since = now if stale_since is None else stale_since
                    if now - stale_since >= STALE_RECONNECT:
                        raise RuntimeError("TTS connection remains behind live audio; reconnecting")
                    continue
                stale_since = None
                pending.append((expires, pcm))
                pending_bytes += size

            now = time.monotonic()
            while pending and pending[0][0] < now:
                pending_bytes -= len(pending.popleft()[1])
            if pending and (output in ready or select.select([], [output], [], 0)[1]):
                expires, pcm = pending.popleft()
                try:
                    count = os.write(output, pcm[:WRITE_BYTES])
                except BlockingIOError:
                    count = 0
                if count < len(pcm):
                    pending.appendleft((expires, pcm[count:]))
                pending_bytes -= count
            if pending_bytes > MAX_BYTES:
                while pending_bytes > CATCH_UP_BYTES:
                    pending_bytes -= len(pending.popleft()[1])
            # FFmpeg logs one timestamp per PCM frame. Unmatched data growing
            # past a pipe's worth indicates a broken decoder contract.
            if len(raw) > 65536 or len(frames) > 400 or len(lines) > 65536:
                raise RuntimeError("TTS decoder stopped supplying paired PCM and timestamps")


def main():
    decoder = subprocess.Popen(
        ["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-loglevel", "repeat+level+info",
         "-analyzeduration", "200k", "-probesize", "32k", "-rtsp_transport", "tcp",
         "-timeout", "5000000", "-i", os.environ["ROVER_AUDIO_TTS_URL"], "-map", "0:a:0",
         "-af", "aformat=sample_fmts=s16:sample_rates=16000:channel_layouts=mono,ashowinfo",
         "-flush_packets", "1", "-f", "s16le", "pipe:1"],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    try:
        relay(decoder.stdout.fileno(), decoder.stderr.fileno())
        return decoder.wait()
    except (BrokenPipeError, RuntimeError) as error:
        print(error, file=sys.stderr)
        return 1
    finally:
        if decoder.poll() is None:
            decoder.kill()
            decoder.wait()


if __name__ == "__main__":
    sys.exit(main())
