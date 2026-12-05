#!/usr/bin/env python3
"""Hardware H.264 encoder with live bitrate control for Raspberry Pi rovers.

Captures from a camera, encodes with the Pi's hardware encoder (v4l2h264enc on
bcm2835-codec), and writes an Annex-B H.264 byte stream to stdout, ready for
the profile's ffmpeg RTSP republisher.

While running it listens on a Unix datagram socket ($ROVER_VIDEO_CONTROL) for
JSON messages such as {"bitrate": 1500000}. A new bitrate is applied to the
running encoder: no restart, no new keyframe and no dropped frames, so viewers
and the RTSP publish stay connected.

Diagnostics go to stderr because stdout carries the video.
"""
import argparse
import json
import os
import signal
import socket
import sys

import gi

gi.require_version("Gst", "1.0")
from gi.repository import GLib, Gst  # noqa: E402

MIN_BITRATE = 100_000
MAX_BITRATE = 10_000_000


def log(message):
    print(f"live_h264: {message}", file=sys.stderr, flush=True)


def env_int(name, default):
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def clamp_bitrate(value):
    return max(MIN_BITRATE, min(MAX_BITRATE, int(value)))


def source_description(args):
    caps = f"width={args.width},height={args.height},framerate={args.fps}/1"
    if args.source == "v4l2":
        # The encoder takes YUY2 directly, so no CPU conversion is needed.
        # USB cameras often describe their colour space in a way the encoder
        # refuses (for example 2:4:16:1); relabelling only the caps fixes
        # negotiation without touching the pixels.
        return (f"v4l2src device={args.device} ! video/x-raw,format=YUY2,{caps} ! "
                "capssetter caps=video/x-raw,colorimetry=bt601")
    if args.source == "libcamera":
        flip = " ! videoflip method=rotate-180" if args.rotate180 else ""
        return f"libcamerasrc ! video/x-raw,format=NV12,{caps}{flip}"
    return f"videotestsrc is-live=true pattern={args.pattern} ! video/x-raw,format=I420,{caps}"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source", choices=["v4l2", "libcamera", "test"], default="v4l2")
    parser.add_argument("--device", default="/dev/video0")
    parser.add_argument("--width", type=int, default=640)
    parser.add_argument("--height", type=int, default=480)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--intra", type=int, default=60, help="keyframe interval in frames")
    parser.add_argument("--rotate180", action="store_true")
    parser.add_argument("--pattern", default="ball", help="videotestsrc pattern for --source test")
    parser.add_argument("--bitrate", type=int, default=env_int("ROVER_VIDEO_BITRATE", 2_000_000))
    parser.add_argument("--control", default=os.environ.get("ROVER_VIDEO_CONTROL", ""))
    args = parser.parse_args()

    Gst.init(None)
    bitrate = clamp_bitrate(args.bitrate)
    pipeline = Gst.parse_launch(
        f"{source_description(args)} ! "
        "v4l2h264enc name=enc extra-controls=\"controls,"
        f"video_bitrate={bitrate},h264_i_frame_period={args.intra},repeat_sequence_header=1\" ! "
        "video/x-h264,level=(string)4,profile=(string)baseline ! "
        "h264parse config-interval=-1 ! video/x-h264,stream-format=byte-stream,alignment=au ! "
        "fdsink fd=1 sync=false"
    )
    encoder = pipeline.get_by_name("enc")
    loop = GLib.MainLoop()

    def set_bitrate(value):
        encoder.set_property("extra-controls", Gst.Structure.new_from_string(f"controls,video_bitrate={value}"))
        log(f"bitrate set to {value} bit/s")

    control = None
    if args.control:
        try:
            os.unlink(args.control)
        except FileNotFoundError:
            pass
        os.makedirs(os.path.dirname(args.control) or ".", exist_ok=True)
        control = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        control.bind(args.control)
        control.setblocking(False)

        def on_control(_fd, _condition):
            try:
                data = control.recv(4096)
                requested = json.loads(data)["bitrate"]
                if not isinstance(requested, int) or isinstance(requested, bool):
                    raise ValueError("bitrate must be an integer")
                set_bitrate(clamp_bitrate(requested))
            except (BlockingIOError, InterruptedError):
                pass
            except (ValueError, KeyError, TypeError) as error:
                log(f"ignored control message: {error}")
            return True

        GLib.io_add_watch(control.fileno(), GLib.IO_IN, on_control)
        log(f"listening for bitrate changes on {args.control}")

    def on_bus(_bus, message):
        if message.type == Gst.MessageType.ERROR:
            error, debug = message.parse_error()
            log(f"pipeline error: {error} ({debug})")
            loop.quit()
        elif message.type == Gst.MessageType.EOS:
            log("end of stream")
            loop.quit()

    bus = pipeline.get_bus()
    bus.add_signal_watch()
    bus.connect("message", on_bus)
    for sig in (signal.SIGTERM, signal.SIGINT):
        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, sig, loop.quit)

    log(f"starting {args.source} {args.width}x{args.height}@{args.fps} at {bitrate} bit/s")
    if pipeline.set_state(Gst.State.PLAYING) == Gst.StateChangeReturn.FAILURE:
        log("pipeline failed to start")
        sys.exit(1)
    try:
        loop.run()
    finally:
        pipeline.set_state(Gst.State.NULL)
        if control is not None:
            control.close()
            try:
                os.unlink(args.control)
            except FileNotFoundError:
                pass
    sys.exit(1)  # The stream should never end on its own; let roverd restart it.


if __name__ == "__main__":
    main()
