package roverd

import (
	"encoding/json"
	"errors"
	"net"
	"path/filepath"
	"testing"
	"time"
)

func TestSendVideoBitrateWithoutListener(t *testing.T) {
	path := filepath.Join(t.TempDir(), "video-control.sock")
	if err := sendVideoBitrate(path, 1_000_000); !errors.Is(err, errNoLiveBitrate) {
		t.Fatalf("missing socket: got %v, want errNoLiveBitrate", err)
	}
	// A socket file left behind by a profile that exited must give the same answer.
	stale, err := net.ListenUnixgram("unixgram", &net.UnixAddr{Name: path, Net: "unixgram"})
	if err != nil {
		t.Fatal(err)
	}
	stale.Close() // Closing a datagram socket leaves its file behind.
	if err := sendVideoBitrate(path, 1_000_000); !errors.Is(err, errNoLiveBitrate) {
		t.Fatalf("stale socket: got %v, want errNoLiveBitrate", err)
	}
}

func TestSendVideoBitrateDeliversJSON(t *testing.T) {
	path := filepath.Join(t.TempDir(), "video-control.sock")
	listener, err := net.ListenUnixgram("unixgram", &net.UnixAddr{Name: path, Net: "unixgram"})
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	if err := sendVideoBitrate(path, 1_500_000); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, 256)
	listener.SetReadDeadline(time.Now().Add(time.Second))
	n, err := listener.Read(buf)
	if err != nil {
		t.Fatal(err)
	}
	var got videoBitratePayload
	if err := json.Unmarshal(buf[:n], &got); err != nil || got.Bitrate != 1_500_000 {
		t.Fatalf("got %q (%v), want bitrate 1500000", buf[:n], err)
	}
}

func TestValidVideoBitrate(t *testing.T) {
	for bitrate, want := range map[int]bool{MinVideoBitrate - 1: false, MinVideoBitrate: true, 2_000_000: true, MaxVideoBitrate: true, MaxVideoBitrate + 1: false} {
		if got := validVideoBitrate(bitrate); got != want {
			t.Errorf("validVideoBitrate(%d) = %v, want %v", bitrate, got, want)
		}
	}
}
