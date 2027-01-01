package roverd

import (
	"context"
	"fmt"
	"io"
	"log"
	"strings"
	"sync"
)

// RoverPeripheralMetadata is the part of a peripheral description that leaves
// roverd. Pin numbers and output mappings intentionally remain private to the
// rover process; the server and browser identify only the declared control.
type RoverPeripheralMetadata struct {
	ID       string                   `json:"id"`
	Name     string                   `json:"name"`
	Controls []RoverPeripheralControl `json:"controls"`
}

// RoverPeripheralControl contains only fields needed to render and operate one
// of the four generic UI controls. Pointer fields preserve legitimate zero
// bounds while still omitting properties that do not apply to a control type.
type RoverPeripheralControl struct {
	ID            string `json:"id"`
	Type          string `json:"type"`
	Name          string `json:"name"`
	Mode          string `json:"mode,omitempty"`
	Minimum       *int   `json:"min,omitempty"`
	Maximum       *int   `json:"max,omitempty"`
	MaximumLength *int   `json:"maxLength,omitempty"`
}

type managedPeripheral struct {
	metadata     RoverPeripheralMetadata
	description  PeripheralDescription
	controls     map[string]PeripheralControl
	client       *FirmataClient
	connection   io.ReadWriteCloser
	devicePath   string
	capabilities [][]FirmataPinCapability
}

// PeripheralManager owns the immutable boot-time inventory and every serial
// connection behind it. The inventory never changes after discovery, even if a
// USB device later disappears; a process restart is the only rescan mechanism.
type PeripheralManager struct {
	piGPIO      *piGPIOPeripheral
	mu          sync.RWMutex
	peripherals []*managedPeripheral
	byID        map[string]*managedPeripheral
	cancel      context.CancelFunc
	closeOnce   sync.Once
	logger      *log.Logger
	failures    chan PeripheralFailure
}

// PeripheralFailure is emitted once when a successfully discovered device's
// serial reader terminates unexpectedly. Device identity is retained even
// though reconnection still requires restarting roverd.
type PeripheralFailure struct {
	ID   string
	Name string
	Err  error
}

// StartupBroadcasts describes the fixed inventory without exposing device
// paths or wiring details on the rover's local console.
func (manager *PeripheralManager) StartupBroadcasts() []string {
	inventory := manager.Inventory()
	if len(inventory) == 0 {
		return []string{"No rover peripherals enabled or detected during startup."}
	}
	messages := make([]string, 0, len(inventory))
	for _, peripheral := range inventory {
		messages = append(messages, fmt.Sprintf(
			"Rover peripheral %q connected as %s with %d additional controls.",
			peripheral.Name,
			peripheral.ID,
			len(peripheral.Controls),
		))
	}
	return messages
}

// Failures exposes unexpected runtime disconnects to the daemon entry point,
// which owns the ConsoleNotifier and therefore owns user-facing wording.
func (manager *PeripheralManager) Failures() <-chan PeripheralFailure {
	if manager == nil {
		return nil
	}
	return manager.failures
}

func newManagedPeripheral(index int, devicePath string, connection io.ReadWriteCloser, client *FirmataClient, description PeripheralDescription, capabilities [][]FirmataPinCapability) *managedPeripheral {
	controls := make(map[string]PeripheralControl, len(description.Controls))
	metadataControls := make([]RoverPeripheralControl, 0, len(description.Controls))
	for _, control := range description.Controls {
		controls[control.ID] = control
		metadataControls = append(metadataControls, RoverPeripheralControl{
			ID:            control.ID,
			Type:          control.Type,
			Name:          control.Name,
			Mode:          control.Mode,
			Minimum:       cloneIntPointer(control.Minimum),
			Maximum:       cloneIntPointer(control.Maximum),
			MaximumLength: cloneIntPointer(control.MaximumLength),
		})
	}

	return &managedPeripheral{
		metadata: RoverPeripheralMetadata{
			ID:       fmt.Sprintf("firmata-%d", index),
			Name:     description.Name,
			Controls: metadataControls,
		},
		description:  description,
		controls:     controls,
		client:       client,
		connection:   connection,
		devicePath:   devicePath,
		capabilities: capabilities,
	}
}

func cloneIntPointer(value *int) *int {
	if value == nil {
		return nil
	}
	cloned := *value
	return &cloned
}

func (peripheral *managedPeripheral) initializeStandardOutputs() error {
	roles := peripheral.description.RoverControls
	if camera := roles.CameraServo; camera != nil {
		if err := peripheral.requirePinMode("cameraServo", camera.Pin, FirmataPinModeServo); err != nil {
			return err
		}
	}
	if headlight := roles.Headlight; headlight != nil {
		if err := peripheral.requirePinMode("headlight", headlight.Pin, FirmataPinModeOutput); err != nil {
			return err
		}
	}
	if laser := roles.Laser; laser != nil {
		if err := peripheral.requirePinMode("laser", laser.Pin, FirmataPinModeOutput); err != nil {
			return err
		}
	}

	pinModes := map[string]byte{"digital": FirmataPinModeOutput, "pwm": FirmataPinModePWM, "servo": FirmataPinModeServo}
	for _, control := range peripheral.description.Controls {
		mode, usesPin := pinModes[control.Output.Type]
		if !usesPin { // custom outputs are handled by the board's own sketch
			continue
		}
		if err := peripheral.requirePinMode("control "+control.ID, *control.Output.Pin, mode); err != nil {
			return err
		}
		pin := byte(*control.Output.Pin)
		if err := peripheral.client.SetPinMode(pin, mode); err != nil {
			return fmt.Errorf("configure control %q as %s: %w", control.ID, control.Output.Type, err)
		}
		if control.Output.Type == "digital" {
			// A generic button begins logically off. Active-low hardware needs a
			// high electrical level to represent that same initial state.
			if err := peripheral.client.SetDigitalPin(pin, control.Output.ActiveLow); err != nil {
				return fmt.Errorf("initialize digital control %q: %w", control.ID, err)
			}
		}
	}
	return nil
}

func (peripheral *managedPeripheral) requirePinMode(owner string, pin int, requiredMode byte) error {
	if pin < 0 || pin >= len(peripheral.capabilities) {
		return fmt.Errorf("%s advertises pin %d, but Firmata reported only %d pins", owner, pin, len(peripheral.capabilities))
	}
	for _, capability := range peripheral.capabilities[pin] {
		if capability.Mode == requiredMode {
			return nil
		}
	}
	return fmt.Errorf("%s advertises pin %d without required Firmata mode 0x%02x", owner, pin, requiredMode)
}

// Role providers share identity and controller construction, without requiring
// internal hardware to pretend it has a Firmata client or serial connection.
type roverRoleProvider interface {
	roleID() string
	hasRole(string) bool
	cameraServo(*log.Logger) (CameraServoController, error)
	toggle(string, *log.Logger) (ToggleController, error)
}

func (p *managedPeripheral) roleID() string { return p.metadata.ID }

func (p *managedPeripheral) hasRole(role string) bool {
	switch role {
	case "cameraServo":
		return p.description.RoverControls.CameraServo != nil
	case "headlight":
		return p.description.RoverControls.Headlight != nil
	case "laser":
		return p.description.RoverControls.Laser != nil
	}
	return false
}

func (p *managedPeripheral) cameraServo(logger *log.Logger) (CameraServoController, error) {
	return newFirmataCameraServo(p, *p.description.RoverControls.CameraServo, logger)
}

func (p *managedPeripheral) toggle(role string, logger *log.Logger) (ToggleController, error) {
	declaration := p.description.RoverControls.Headlight
	if role == "laser" {
		declaration = p.description.RoverControls.Laser
	}
	return newFirmataToggle(role, p, *declaration, logger)
}

func (manager *PeripheralManager) roleProvider(role string) (roverRoleProvider, error) {
	if manager == nil {
		return nil, nil
	}
	manager.mu.RLock()
	defer manager.mu.RUnlock()
	var selected roverRoleProvider
	var ids []string
	consider := func(provider roverRoleProvider) {
		if provider.hasRole(role) {
			selected = provider
			ids = append(ids, provider.roleID())
		}
	}
	for _, peripheral := range manager.peripherals {
		consider(peripheral)
	}
	if manager.piGPIO != nil {
		consider(manager.piGPIO)
	}
	if len(ids) > 1 {
		return nil, fmt.Errorf("rover peripheral role %s has multiple providers: %s", role, strings.Join(ids, ", "))
	}
	return selected, nil
}

func (manager *PeripheralManager) NewCameraServo(logger *log.Logger) (CameraServoController, error) {
	provider, err := manager.roleProvider("cameraServo")
	if err != nil || provider == nil {
		return nil, err
	}
	return provider.cameraServo(logger)
}

func (manager *PeripheralManager) NewToggle(role string, logger *log.Logger) (ToggleController, error) {
	provider, err := manager.roleProvider(role)
	if err != nil || provider == nil {
		return nil, err
	}
	return provider.toggle(role, logger)
}

// StartInternal starts automatic functions after role registration. BRC belongs
// to the internal peripheral lifecycle rather than the daemon entry point.
func (manager *PeripheralManager) StartInternal(ctx context.Context) error {
	if manager == nil || manager.piGPIO == nil {
		return nil
	}
	return manager.piGPIO.start(ctx, manager.logger)
}

// Inventory returns a defensive copy in startup order. Server reconnects reuse
// this same list and therefore never cause a USB rescan or ID reassignment.
func (manager *PeripheralManager) Inventory() []RoverPeripheralMetadata {
	if manager == nil {
		return nil
	}
	manager.mu.RLock()
	defer manager.mu.RUnlock()

	inventory := make([]RoverPeripheralMetadata, 0, len(manager.peripherals))
	for _, peripheral := range manager.peripherals {
		metadata := peripheral.metadata
		metadata.Controls = make([]RoverPeripheralControl, 0, len(peripheral.metadata.Controls))
		for _, control := range peripheral.metadata.Controls {
			control.Minimum = cloneIntPointer(control.Minimum)
			control.Maximum = cloneIntPointer(control.Maximum)
			control.MaximumLength = cloneIntPointer(control.MaximumLength)
			metadata.Controls = append(metadata.Controls, control)
		}
		inventory = append(inventory, metadata)
	}
	if manager.piGPIO != nil {
		inventory = append(inventory, RoverPeripheralMetadata{ID: "pi-gpio", Name: "Pi GPIO", Controls: []RoverPeripheralControl{}})
	}
	return inventory
}

// Close releases every discovered USB connection exactly once. It does not
// alter inventory or attempt to reconnect devices because shutdown/restart is
// the lifecycle boundary chosen for this feature.
func (manager *PeripheralManager) Close() {
	if manager == nil {
		return
	}
	manager.closeOnce.Do(func() {
		if manager.cancel != nil {
			manager.cancel()
		}
		if manager.piGPIO != nil {
			manager.piGPIO.close()
		}
		manager.mu.Lock()
		defer manager.mu.Unlock()
		for _, peripheral := range manager.peripherals {
			if err := peripheral.connection.Close(); err != nil {
				manager.logger.Printf("close rover peripheral %s on %s: %v", peripheral.metadata.ID, peripheral.devicePath, err)
			}
		}
	})
}
