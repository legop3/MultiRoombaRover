package roverd

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// WiFiStats contains only network details that are useful in the UI. The
// wireless interface name is intentionally not part of this struct because the
// rover fleet has one active Wi-Fi interface and the user asked not to display
// it.
type WiFiStats struct {
	SSIDSample    string   `json:"ssidSample,omitempty"`
	FrequencyMhz  *int     `json:"frequencyMhz,omitempty"`
	SignalDbm     *float64 `json:"signalDbm,omitempty"`
	Quality       *float64 `json:"quality,omitempty"`
	QualityMax    *float64 `json:"qualityMax,omitempty"`
	NoiseDbm      *float64 `json:"noiseDbm,omitempty"`
	RXBitrateMbit *float64 `json:"rxBitrateMbit,omitempty"`
	TXBitrateMbit *float64 `json:"txBitrateMbit,omitempty"`
	RXBytes       *uint64  `json:"rxBytes,omitempty"`
	TXBytes       *uint64  `json:"txBytes,omitempty"`
	RXPackets     *uint64  `json:"rxPackets,omitempty"`
	TXPackets     *uint64  `json:"txPackets,omitempty"`
	DownloadMbps  *float64 `json:"downloadMbps,omitempty"`
	UploadMbps    *float64 `json:"uploadMbps,omitempty"`
	InactiveMs    *int     `json:"inactiveMs,omitempty"`

	// networkSampledAt records the instant associated with the kernel byte
	// counters. Keeping it out of JSON lets the websocket loop calculate rates
	// with monotonic Go timestamps without expanding the browser contract with
	// an implementation-only value.
	networkSampledAt time.Time
}

// networkRateSample is scoped to one rover websocket connection. A new
// connection intentionally starts a new baseline so counters from an old boot
// or network interface lifetime can never create an artificial traffic spike.
type networkRateSample struct {
	rxBytes   uint64
	txBytes   uint64
	sampledAt time.Time
}

func collectWiFiStats(ctx context.Context) (*WiFiStats, error) {
	iface, stats, err := readWirelessStats()
	if err != nil {
		return nil, err
	}

	// The interface is used only for local collection. It is not copied into
	// WiFiStats because the UI does not need to expose Linux device names.
	iwErr := enrichWiFiWithIW(ctx, iface, stats)

	// Read the kernel counters after iw because iw also provides cumulative
	// station counters. The kernel interface values deliberately win: they are
	// the host-traffic source used for both the cumulative display and Mbps math.
	// Link capacity still comes independently from iw's bitrate fields.
	counterErr := enrichWiFiWithNetworkCounters(iface, stats)
	return stats, errors.Join(counterErr, iwErr)
}

func enrichWiFiWithNetworkCounters(iface string, stats *WiFiStats) error {
	basePath := "/sys/class/net/" + iface + "/statistics/"
	rxBytes, err := readUintFile(basePath + "rx_bytes")
	if err != nil {
		return fmt.Errorf("read %s receive bytes: %w", iface, err)
	}
	txBytes, err := readUintFile(basePath + "tx_bytes")
	if err != nil {
		return fmt.Errorf("read %s transmit bytes: %w", iface, err)
	}

	stats.RXBytes = &rxBytes
	stats.TXBytes = &txBytes
	// Capture the timestamp immediately beside the counter reads so unrelated
	// host-stat collection latency cannot distort the elapsed-time divisor.
	stats.networkSampledAt = time.Now()
	return nil
}

func applyNetworkThroughput(stats *WiFiStats, previous *networkRateSample) *networkRateSample {
	if stats == nil || stats.RXBytes == nil || stats.TXBytes == nil || stats.networkSampledAt.IsZero() {
		// Do not discard the last valid baseline during a temporary read failure.
		// The next successful calculation then covers the full elapsed interval and
		// remains an accurate average for all traffic transferred during the gap.
		return previous
	}

	current := &networkRateSample{
		rxBytes:   *stats.RXBytes,
		txBytes:   *stats.TXBytes,
		sampledAt: stats.networkSampledAt,
	}
	if previous == nil {
		return current
	}

	elapsed := current.sampledAt.Sub(previous.sampledAt).Seconds()
	// Linux counters can return to zero after an interface reset. Re-baselining
	// on any decrease prevents unsigned underflow from becoming a huge false
	// throughput spike in the host-stat card.
	if elapsed <= 0 || current.rxBytes < previous.rxBytes || current.txBytes < previous.txBytes {
		return current
	}

	downloadMbps := bytesToMbps(current.rxBytes-previous.rxBytes, elapsed)
	uploadMbps := bytesToMbps(current.txBytes-previous.txBytes, elapsed)
	stats.DownloadMbps = &downloadMbps
	stats.UploadMbps = &uploadMbps
	return current
}

func bytesToMbps(byteDelta uint64, elapsedSeconds float64) float64 {
	// Mbps uses decimal megabits, matching network equipment and link-rate
	// conventions: eight bits per byte and 1,000,000 bits per megabit.
	return roundOneDecimal((float64(byteDelta) * 8) / elapsedSeconds / 1_000_000)
}

func readWirelessStats() (string, *WiFiStats, error) {
	file, err := os.Open("/proc/net/wireless")
	if err != nil {
		return "", nil, err
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	lineNumber := 0
	for scanner.Scan() {
		lineNumber++
		if lineNumber <= 2 {
			continue
		}
		iface, stats, ok := parseWirelessLine(scanner.Text())
		if ok {
			return iface, stats, nil
		}
	}
	if err := scanner.Err(); err != nil {
		return "", nil, err
	}
	return "", nil, fmt.Errorf("no active wireless stats")
}

func parseWirelessLine(line string) (string, *WiFiStats, bool) {
	parts := strings.Fields(strings.TrimSpace(line))
	if len(parts) < 5 {
		return "", nil, false
	}
	iface := strings.TrimSuffix(parts[0], ":")
	if iface == "" {
		return "", nil, false
	}

	stats := &WiFiStats{}
	if quality, err := parseWirelessFloat(parts[2]); err == nil {
		stats.Quality = &quality
		qualityMax := 70.0
		stats.QualityMax = &qualityMax
	}
	if signal, err := parseWirelessFloat(parts[3]); err == nil && signal > -200 {
		stats.SignalDbm = &signal
	}
	if noise, err := parseWirelessFloat(parts[4]); err == nil && noise > -200 {
		stats.NoiseDbm = &noise
	}
	return iface, stats, true
}

func parseWirelessFloat(raw string) (float64, error) {
	return strconv.ParseFloat(strings.TrimSuffix(raw, "."), 64)
}

func enrichWiFiWithIW(ctx context.Context, iface string, stats *WiFiStats) error {
	out, err := runCommand(ctx, "iw", "dev", iface, "link")
	if err != nil {
		return err
	}
	for _, line := range strings.Split(out, "\n") {
		parseIWLine(strings.TrimSpace(line), stats)
	}
	return nil
}

func parseIWLine(line string, stats *WiFiStats) {
	switch {
	case strings.HasPrefix(line, "SSID:"):
		ssid := strings.TrimSpace(strings.TrimPrefix(line, "SSID:"))
		stats.SSIDSample = sampleSSID(ssid)
	case strings.HasPrefix(line, "freq:"):
		if value, ok := parseFirstInt(strings.TrimSpace(strings.TrimPrefix(line, "freq:"))); ok {
			stats.FrequencyMhz = &value
		}
	case strings.HasPrefix(line, "signal:"):
		if value, ok := parseFirstFloat(strings.TrimSpace(strings.TrimPrefix(line, "signal:"))); ok {
			stats.SignalDbm = &value
		}
	case strings.HasPrefix(line, "rx bitrate:"):
		if value, ok := parseFirstFloat(strings.TrimSpace(strings.TrimPrefix(line, "rx bitrate:"))); ok {
			stats.RXBitrateMbit = &value
		}
	case strings.HasPrefix(line, "tx bitrate:"):
		if value, ok := parseFirstFloat(strings.TrimSpace(strings.TrimPrefix(line, "tx bitrate:"))); ok {
			stats.TXBitrateMbit = &value
		}
	case strings.HasPrefix(line, "inactive time:"):
		if value, ok := parseFirstInt(strings.TrimSpace(strings.TrimPrefix(line, "inactive time:"))); ok {
			stats.InactiveMs = &value
		}
	case strings.HasPrefix(line, "RX:"):
		parseIWPackedCounter(strings.TrimSpace(strings.TrimPrefix(line, "RX:")), &stats.RXBytes, &stats.RXPackets)
	case strings.HasPrefix(line, "TX:"):
		parseIWPackedCounter(strings.TrimSpace(strings.TrimPrefix(line, "TX:")), &stats.TXBytes, &stats.TXPackets)
	}
}

func parseIWPackedCounter(raw string, bytesTarget **uint64, packetsTarget **uint64) {
	fields := strings.Fields(raw)
	if len(fields) == 0 {
		return
	}
	if bytes, err := strconv.ParseUint(fields[0], 10, 64); err == nil {
		*bytesTarget = &bytes
	}
	for idx, field := range fields {
		if strings.HasPrefix(field, "(") && idx+1 < len(fields) {
			packetText := strings.TrimPrefix(field, "(")
			if packets, err := strconv.ParseUint(packetText, 10, 64); err == nil {
				*packetsTarget = &packets
			}
			return
		}
	}
}

func sampleSSID(ssid string) string {
	runes := []rune(ssid)
	var builder strings.Builder
	for idx, r := range runes {
		if idx%2 == 0 {
			builder.WriteRune(r)
		}
	}
	return builder.String()
}

func parseFirstFloat(raw string) (float64, bool) {
	fields := strings.Fields(raw)
	if len(fields) == 0 {
		return 0, false
	}
	value, err := strconv.ParseFloat(fields[0], 64)
	return value, err == nil
}

func parseFirstInt(raw string) (int, bool) {
	fields := strings.Fields(raw)
	if len(fields) == 0 {
		return 0, false
	}
	value, err := strconv.Atoi(fields[0])
	return value, err == nil
}
