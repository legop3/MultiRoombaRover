package roverd

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"path/filepath"
	"sort"
	"time"

	"github.com/tarm/serial"
)

const (
	peripheralBaud        = 115200
	peripheralReadTimeout = 100 * time.Millisecond
)

const (
	peripheralStartupWait      = 2 * time.Second
	peripheralHandshakeTimeout = 5 * time.Second
	peripheralFirmwareName     = "RoverPeripheralFirmata"
)

type peripheralDiscoveryDependencies struct {
	listCandidates func(excludedDevice string) ([]string, error)
	open           func(devicePath string) (io.ReadWriteCloser, error)
	sleep          func(time.Duration)
	startupWait    time.Duration
	handshakeWait  time.Duration
}

// DiscoverPeripheralManager performs the one and only peripheral scan for this
// roverd process. The Roomba Open Interface serial device is explicitly
// excluded because it belongs to SerialAdapter and must never be probed as an
// ESP32 peripheral.
func DiscoverPeripheralManager(ctx context.Context, excludedDevice string, logger *log.Logger) (*PeripheralManager, error) {
	dependencies := peripheralDiscoveryDependencies{
		listCandidates: listPeripheralCandidates,
		open: func(devicePath string) (io.ReadWriteCloser, error) {
			return serial.OpenPort(&serial.Config{
				Name:        devicePath,
				Baud:        peripheralBaud,
				ReadTimeout: peripheralReadTimeout,
			})
		},
		sleep:         time.Sleep,
		startupWait:   peripheralStartupWait,
		handshakeWait: peripheralHandshakeTimeout,
	}
	return discoverPeripheralManager(ctx, excludedDevice, logger, dependencies)
}

func discoverPeripheralManager(ctx context.Context, excludedDevice string, logger *log.Logger, dependencies peripheralDiscoveryDependencies) (*PeripheralManager, error) {
	managerContext, cancel := context.WithCancel(ctx)
	manager := &PeripheralManager{
		byID:     make(map[string]*managedPeripheral),
		cancel:   cancel,
		logger:   logger,
		failures: make(chan PeripheralFailure, 16),
	}

	candidates, err := dependencies.listCandidates(excludedDevice)
	if err != nil {
		manager.Close()
		return nil, fmt.Errorf("list peripheral serial devices: %w", err)
	}

	for _, devicePath := range candidates {
		connection, err := dependencies.open(devicePath)
		if err != nil {
			logger.Printf("skipping peripheral candidate %s: open failed: %v", devicePath, err)
			continue
		}

		// UART bridge and native-USB development boards may reset when opened.
		// Waiting and then draining boot fragments gives the handshake a fresh
		// parser boundary instead of occasionally starting inside an old SysEx.
		dependencies.sleep(dependencies.startupWait)
		if err := drainPeripheralSerial(connection); err != nil {
			connection.Close()
			logger.Printf("skipping peripheral candidate %s: drain failed: %v", devicePath, err)
			continue
		}

		client := NewFirmataClient(connection)
		client.Start(managerContext)
		firmware, err := withTimeout(managerContext, dependencies.handshakeWait, client.QueryFirmware)
		if err != nil {
			connection.Close()
			logger.Printf("skipping peripheral candidate %s: Firmata query failed: %v", devicePath, err)
			continue
		}
		if firmware.Name != peripheralFirmwareName {
			connection.Close()
			logger.Printf("skipping Firmata device %s: firmware %q does not expose rover peripherals", devicePath, firmware.Name)
			continue
		}

		capabilities, err := withTimeout(managerContext, dependencies.handshakeWait, client.QueryCapabilities)
		if err != nil {
			connection.Close()
			manager.Close()
			return nil, fmt.Errorf("query capabilities from rover peripheral %s: %w", devicePath, err)
		}
		description, err := withTimeout(managerContext, dependencies.handshakeWait, client.Describe)
		if err != nil {
			connection.Close()
			manager.Close()
			return nil, fmt.Errorf("describe rover peripheral %s: %w", devicePath, err)
		}

		peripheral := newManagedPeripheral(len(manager.peripherals), devicePath, connection, client, description, capabilities)
		if err := peripheral.initializeStandardOutputs(); err != nil {
			connection.Close()
			manager.Close()
			return nil, fmt.Errorf("initialize rover peripheral %s: %w", devicePath, err)
		}
		manager.peripherals = append(manager.peripherals, peripheral)
		manager.byID[peripheral.metadata.ID] = peripheral
		client.SetTerminalErrorHandler(func(terminalErr error) {
			failure := PeripheralFailure{ID: peripheral.metadata.ID, Name: peripheral.metadata.Name, Err: terminalErr}
			select {
			case manager.failures <- failure:
			default:
				// The channel is intentionally bounded because broadcasts are
				// diagnostic. Never block a Firmata reader during a fleet-wide
				// shutdown or an unlikely burst of simultaneous USB failures.
				logger.Printf("peripheral failure notification queue full for %s: %v", peripheral.metadata.ID, terminalErr)
			}
		})
		logger.Printf("discovered rover peripheral %s on %s with %d generic controls", description.Name, devicePath, len(description.Controls))
	}

	return manager, nil
}

func withTimeout[T any](ctx context.Context, timeout time.Duration, query func(context.Context) (T, error)) (T, error) {
	queryContext, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return query(queryContext)
}

func listPeripheralCandidates(excludedDevice string) ([]string, error) {
	patterns := []string{
		"/dev/serial/by-id/*",
		"/dev/ttyUSB*",
		"/dev/ttyACM*",
	}
	var matchesInPreferenceOrder []string

	for _, pattern := range patterns {
		matches, err := filepath.Glob(pattern)
		if err != nil {
			return nil, err
		}
		sort.Strings(matches)
		matchesInPreferenceOrder = append(matchesInPreferenceOrder, matches...)
	}
	return uniquePeripheralCandidates(matchesInPreferenceOrder, excludedDevice), nil
}

func uniquePeripheralCandidates(matches []string, excludedDevice string) []string {
	excludedCanonical := canonicalDevicePath(excludedDevice)
	seen := make(map[string]struct{})
	var candidates []string
	for _, match := range matches {
		canonical := canonicalDevicePath(match)
		if canonical == excludedCanonical {
			continue
		}
		if _, exists := seen[canonical]; exists {
			continue
		}
		seen[canonical] = struct{}{}
		// /dev/serial/by-id matches are passed first, so retaining the first
		// spelling favors stable names while still removing each tty alias.
		candidates = append(candidates, match)
	}
	return candidates
}

func canonicalDevicePath(devicePath string) string {
	if devicePath == "" {
		return ""
	}
	resolved, err := filepath.EvalSymlinks(devicePath)
	if err == nil {
		return resolved
	}
	abs, err := filepath.Abs(devicePath)
	if err == nil {
		return filepath.Clean(abs)
	}
	return filepath.Clean(devicePath)
}

func drainPeripheralSerial(connection io.Reader) error {
	buffer := make([]byte, 256)
	for {
		_, err := connection.Read(buffer)
		if errors.Is(err, io.EOF) {
			// tarm/serial uses EOF to mean its short read timeout elapsed. That
			// quiet interval is precisely the boundary needed before handshaking.
			return nil
		}
		if err != nil {
			return err
		}
	}
}
