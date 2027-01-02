package roverd

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"sync/atomic"
	"time"

	"nhooyr.io/websocket"
)

const dialTimeout = 10 * time.Second

const pingInterval = 15 * time.Second

const pingTimeout = 5 * time.Second

type WSClient struct {
	autoCharge   *AutoChargeController
	runtime      roverRuntime
	docking      dockingController
	commandMu    sync.Mutex
	stopping     atomic.Bool
	stateChanged chan struct{}
	stateMu      sync.Mutex
	roverState   RoverState
	cfg          *Config
	adapter      *SerialAdapter
	sensorFrames <-chan []byte
	events       chan RoverEvent
	media        *MediaSupervisor
	servo        CameraServoController
	headlight    ToggleController
	laser        ToggleController
	peripherals  *PeripheralManager
	log          *log.Logger
	console      *ConsoleNotifier
	recoverMu    sync.Mutex
	recovering   bool
	watchdogMu   sync.Mutex
	watchdogOpen bool
	watchdogOK   bool
	lastAux      motorPWMPayload
	autoSideOn   bool
	connMu       sync.Mutex
	connected    bool
	disconnectT  *time.Timer
	rebootT      *time.Timer
	seekIssued   bool
	rebootIssued bool
}

func NewWSClient(cfg *Config, adapter *SerialAdapter, frames <-chan []byte, events chan RoverEvent, media *MediaSupervisor, servo CameraServoController, headlight ToggleController, laser ToggleController, peripherals *PeripheralManager, logger *log.Logger, console *ConsoleNotifier) *WSClient {
	client := &WSClient{
		autoCharge:   NewAutoChargeController(adapter, events, logger),
		stateChanged: make(chan struct{}, 1),
		cfg:          cfg,
		adapter:      adapter,
		sensorFrames: frames,
		events:       events,
		media:        media,
		servo:        servo,
		headlight:    headlight,
		laser:        laser,
		peripherals:  peripherals,
		log:          logger,
		console:      console,
	}
	client.roverState.Speaker = loadSpeakerSettings(logger)
	return client
}

func (c *WSClient) Run(ctx context.Context) error {
	if c.stopping.Load() {
		return fmt.Errorf("roverd is stopping")
	}

	ctx, stop := context.WithCancel(ctx)
	defer stop()
	dialCtx, cancel := context.WithTimeout(ctx, dialTimeout)
	conn, _, err := websocket.Dial(dialCtx, c.cfg.ServerURL, nil)
	cancel()
	if err != nil {
		c.markDisconnected()
		return err
	}
	c.markConnected()
	defer conn.Close(websocket.StatusInternalError, "closed")
	defer c.markDisconnected()

	c.refreshState()
	if err := c.sendHello(ctx, conn); err != nil {
		return err
	}
	if err := c.adapter.StartSensorStream(); err != nil {
		c.log.Printf("sensor stream init failed: %v", err)
	}

	errCh := make(chan error, 2)
	go func() {
		errCh <- c.readLoop(ctx, conn)
	}()
	go func() {
		if err := keepalive(ctx, conn); err != nil {
			errCh <- err
		}
	}()
	go c.forwardSensors(ctx, conn)
	go c.forwardState(ctx, conn)

	select {
	case <-ctx.Done():
		conn.Close(websocket.StatusNormalClosure, "context done")
		return ctx.Err()
	case err := <-errCh:
		return err
	}
}

func (c *WSClient) sendHello(ctx context.Context, conn *websocket.Conn) error {
	// Built-in metadata comes from the selected controller, not necessarily
	// saved configuration. An ESP32 can enable a role whose native GPIO entry is disabled.
	cameraServoConfig := CameraServoConfig{}
	if c.servo != nil {
		cameraServoConfig = c.servo.Configuration()
	}
	headlightConfig := GPIOToggleConfig{}
	if c.headlight != nil {
		headlightConfig = c.headlight.Configuration()
	}
	laserConfig := GPIOToggleConfig{}
	if c.laser != nil {
		laserConfig = c.laser.Configuration()
	}
	msg := helloMessage{
		Type:          "hello",
		Name:          c.cfg.Name,
		Description:   c.cfg.Description,
		Colors:        c.cfg.Colors,
		Battery:       c.cfg.Battery,
		MaxWheelSpeed: c.cfg.MaxWheelMMs,
		Media:         c.cfg.MediaMetadata(),
		CameraServo:   cameraServoConfig,
		Audio:         c.cfg.Audio,
		Speaker:       c.speakerSettings(),
		Headlight:     headlightConfig,
		Laser:         laserConfig,
		Peripherals:   c.peripherals.Inventory(),
		Private:       c.cfg.Private,
	}
	c.log.Printf("sending hello (camera servo enabled=%v pin=%d)", msg.CameraServo.Enabled, msg.CameraServo.Pin)
	return writeJSON(ctx, conn, msg)
}

func (c *WSClient) readLoop(ctx context.Context, conn *websocket.Conn) error {
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return err
		}
		var msg inboundMessage
		if err := json.Unmarshal(data, &msg); err != nil {
			c.log.Printf("invalid command: %v", err)
			continue
		}
		if msg.ID == "" {
			continue
		}
		status := "ok"
		cmdErr := c.dispatch(ctx, &msg)
		if cmdErr != nil {
			status = "error"
		}
		ack := ackMessage{
			Type:   "ack",
			ID:     msg.ID,
			Status: status,
		}
		if cmdErr != nil {
			ack.Error = cmdErr.Error()
		}
		if err := writeJSON(ctx, conn, ack); err != nil {
			return err
		}
	}
}

func (c *WSClient) forwardSensors(ctx context.Context, conn *websocket.Conn) {
	const (
		sensorSilenceTimeout   = 5 * time.Second
		sensorRecoveryCooldown = 3 * time.Second
	)

	timer := time.NewTimer(sensorSilenceTimeout)
	defer timer.Stop()

	resetTimer := func() {
		if !timer.Stop() {
			select {
			case <-timer.C:
			default:
			}
		}
		timer.Reset(sensorSilenceTimeout)
	}

	lastRecovery := time.Time{}
	lastFrame := time.Now()

	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			now := time.Now()
			if !lastRecovery.IsZero() && now.Sub(lastRecovery) < sensorRecoveryCooldown {
				resetTimer()
				continue
			}

			idleFor := now.Sub(lastFrame)
			if idleFor < 0 {
				idleFor = sensorSilenceTimeout
			}

			c.recoverSensorStream(idleFor)
			lastRecovery = now
			resetTimer()
		case frame := <-c.sensorFrames:
			// A real sensor frame is the authoritative end of a watchdog
			// episode. Successfully sending the OI restart commands alone does
			// not prove that the Roomba resumed producing sensor data.
			c.closeSensorWatchdogEpisode()
			lastFrame = time.Now()
			resetTimer()
			msg := sensorMessage{
				Type:      "sensor",
				Timestamp: time.Now().UnixMilli(),
				Data:      base64.StdEncoding.EncodeToString(frame),
			}
			if err := writeJSON(ctx, conn, msg); err != nil {
				c.log.Printf("sensor send failed: %v", err)
				return
			}
		}
	}
}

func (c *WSClient) forwardState(ctx context.Context, conn *websocket.Conn) {
	send := func() error {
		c.stateMu.Lock()
		state := c.roverState
		c.stateMu.Unlock()
		return writeJSON(ctx, conn, map[string]any{"type": "roverState", "state": state})
	}
	if err := send(); err != nil {
		conn.CloseNow()
		return
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-c.stateChanged:
			if err := send(); err != nil {
				conn.CloseNow()
				return
			}
		}
	}
}

func writeJSON(ctx context.Context, conn *websocket.Conn, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return conn.Write(ctx, websocket.MessageText, data)
}

func keepalive(ctx context.Context, conn *websocket.Conn) error {
	ticker := time.NewTicker(pingInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			pingCtx, cancel := context.WithTimeout(ctx, pingTimeout)
			err := conn.Ping(pingCtx)
			cancel()
			if err != nil {
				return err
			}
		}
	}
}
