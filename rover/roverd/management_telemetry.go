package roverd

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"time"

	"nhooyr.io/websocket"
)

func (c *ManagementClient) forwardHostStats(ctx context.Context, conn *websocket.Conn) {
	var previousNetworkSample *networkRateSample

	send := func() bool {
		// Host stats are collected on demand so each outbound message describes
		// the current host state. Collection failures are encoded into the stats
		// payload, which keeps this telemetry path from closing the rover socket.
		stats := CollectHostStats(ctx)
		// Throughput is derived here because this loop owns the ordered, periodic
		// samples for one connection. CollectHostStats stays independent, while a
		// reconnect automatically receives a clean counter baseline.
		previousNetworkSample = applyNetworkThroughput(stats.WiFi, previousNetworkSample)
		msg := hostStatsMessage{
			Type:      "hostStats",
			Timestamp: time.Now().UnixMilli(),
			Stats:     stats,
		}
		if err := writeJSON(ctx, conn, msg); err != nil {
			c.log.Printf("host stats send failed: %v", err)
			return false
		}
		return true
	}

	// Send once immediately so a newly connected rover can populate the UI
	// without waiting for the first ticker interval.
	if !send() {
		return
	}

	ticker := time.NewTicker(hostStatsInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if !send() {
				return
			}
		}
	}
}

// Persist only the latest update result, so reconnects do not depend on an
// in-memory event surviving the service restart.
func readUpdateStatus() json.RawMessage {
	data, err := os.ReadFile("/var/lib/roverd/update-status.json")
	if err != nil || !json.Valid(data) {
		return nil
	}
	return data
}

func (m *ManagementClient) forwardUpdateStatus(ctx context.Context, conn *websocket.Conn) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	var previous json.RawMessage
	for {
		current := readUpdateStatus()
		if current != nil && !bytes.Equal(current, previous) {
			if err := writeJSON(ctx, conn, map[string]any{"type": "updateStatus", "status": current}); err != nil {
				return
			}
			previous = current
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (m *ManagementClient) mediaStatus() map[string]string {
	if m.media == nil {
		return nil
	}
	return m.media.Status()
}

func (m *ManagementClient) profileCatalog() map[string][]MediaProfile {
	profiles, err := LoadMediaProfiles(m.repo)
	if err != nil {
		m.log.Printf("profile catalog: %v", err)
		return map[string][]MediaProfile{}
	}
	return profiles
}
