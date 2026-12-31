package roverd

import (
	"context"
	"encoding/base64"
	"encoding/binary"
	"fmt"
)

func (c *WSClient) dispatch(ctx context.Context, msg *inboundMessage) error {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.stopping.Load() {
		return fmt.Errorf("roverd is stopping")
	}
	if msg.Type == "speaker" && msg.Speaker != nil {
		return c.handleSpeaker(msg.Speaker)
	}
	if handled, err := c.blockedByDocking(msg); handled {
		return err
	}
	switch {
	case msg.Type == "undock" || msg.Type == "dockAssist" || msg.Type == "autoDock" || msg.Type == "cancelDocking":
		return c.dockingCommand(msg)
	case msg.DriveDirect != nil:
		return c.handleDrive(msg.DriveDirect)
	case msg.MotorPWM != nil:
		c.lastAux = motorPWMPayload{
			Main:   clamp(msg.MotorPWM.Main, -127, 127),
			Side:   clamp(msg.MotorPWM.Side, -127, 127),
			Vacuum: clamp(msg.MotorPWM.Vacuum, 0, 127),
		}
		c.autoSideOn = false
		return c.adapter.MotorPWM(c.lastAux.Main, c.lastAux.Side, c.lastAux.Vacuum)
	case msg.SensorStream != nil:
		if msg.SensorStream.Enable {
			return c.adapter.StartSensorStream()
		}
		return nil
	case msg.Raw != "":
		return c.handleRaw(msg.Raw)
	case msg.Servo != nil:
		if c.docking.assist {
			return fmt.Errorf("camera controlled by dock assist")
		}
		if c.servo == nil {
			return fmt.Errorf("camera servo disabled")
		}
		return c.handleServoCommand(msg.Servo)
	case msg.TTS != nil:
		// Speech is synthesized by the server and consumed by the always-on
		// speaker media profile. Keep the command for rover-side acknowledgement and
		// protocol visibility, but never synthesize it locally.
		return nil
	case msg.Headlight != nil:
		return c.handleToggleCommand("headlight", c.headlight, msg.Headlight)
	case msg.Laser != nil:
		return c.handleToggleCommand("laser", c.laser, msg.Laser)
	case msg.Peripheral != nil:
		return c.peripherals.SetControl(msg.Peripheral.ID, msg.Peripheral.Control, msg.Peripheral.Value)
	case msg.Song != nil:
		slot := 0
		if msg.Song.Slot != nil {
			slot = clamp(*msg.Song.Slot, 0, 4)
		}
		return c.adapter.PlaySong(slot, msg.Song.Notes)
	default:
		return fmt.Errorf("unsupported command type: %s", msg.Type)
	}
}

// blockedByDocking keeps commands away from the motors while the rover is on a
// dock or getting on or off one. A blocked command is either ignored or refused.
func (c *WSClient) blockedByDocking(msg *inboundMessage) (blocked bool, err error) {
	// Once accepted, undocking owns the rover until contact is lost or its
	// three-second reverse timeout expires. This includes neutral joystick
	// input, protection output, raw mode commands, and cancellation requests.
	if c.docking.operation != nil {
		return true, nil
	}
	// While docking itself the rover ignores motor commands, as the Roomba's own
	// seek does. A driver takes over by changing the mode, undocking or cancelling;
	// anything else here is a resting joystick or the server's bump protection.
	if c.docking.smart != nil {
		if msg.DriveDirect != nil || msg.MotorPWM != nil {
			return true, nil
		}
		if raw, err := base64.StdEncoding.DecodeString(msg.Raw); err == nil && len(raw) > 0 {
			switch {
			case isModeCommand(raw[0]) || raw[0] == oiSeekDock:
				c.stopSmartDock()
			case isMotorCommand(raw[0]):
				return true, nil
			}
		}
	}
	// Hold incoming motor commands while contact is present so they cannot
	// undo the contact stop before charging starts. Contact loss releases this.
	if c.runtime.sample.docked() {
		moving := msg.DriveDirect != nil && (msg.DriveDirect.Left != 0 || msg.DriveDirect.Right != 0)
		motors := msg.MotorPWM != nil && (msg.MotorPWM.Main != 0 || msg.MotorPWM.Side != 0 || msg.MotorPWM.Vacuum != 0)
		if moving || motors {
			return true, fmt.Errorf("motion blocked while docked; undock first")
		}
		if msg.Raw != "" {
			raw, err := base64.StdEncoding.DecodeString(msg.Raw)
			if err != nil {
				return true, err
			}
			if len(raw) > 0 && isMotorCommand(raw[0]) {
				return true, fmt.Errorf("raw motor command blocked while docked")
			}
		}
	}
	return false, nil
}

func (c *WSClient) handleDrive(drive *driveDirectPayload) error {
	left := clamp(drive.Left, -c.cfg.MaxWheelMMs, c.cfg.MaxWheelMMs)
	right := clamp(drive.Right, -c.cfg.MaxWheelMMs, c.cfg.MaxWheelMMs)
	left, right = c.limitAssistDrive(left, right)
	if err := c.adapter.DriveDirect(left, right); err != nil {
		return err
	}
	c.applyAutoSideBrush(left, right)
	return nil
}

// applyAutoSideBrush runs the side brush while the rover moves, unless the driver
// already controls that brush.
func (c *WSClient) applyAutoSideBrush(left, right int) {
	speed := clamp(c.cfg.AutoSideBrush.Speed, -127, 127)
	moving := left != 0 || right != 0
	if !c.cfg.AutoSideBrush.Enabled || !moving {
		if c.autoSideOn {
			c.autoSideOn = false
			if err := c.adapter.MotorPWM(c.lastAux.Main, c.lastAux.Side, c.lastAux.Vacuum); err != nil {
				c.log.Printf("auto side brush stop failed: %v", err)
			}
		}
		return
	}
	if c.lastAux.Side != 0 || speed == 0 {
		c.autoSideOn = false
		return
	}
	if c.autoSideOn {
		return
	}
	if err := c.adapter.MotorPWM(c.lastAux.Main, speed, c.lastAux.Vacuum); err != nil {
		c.log.Printf("auto side brush start failed: %v", err)
		return
	}
	c.autoSideOn = true
}

func (c *WSClient) handleRaw(encoded string) error {
	buf, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return fmt.Errorf("raw decode: %w", err)
	}
	if len(buf) > 0 && (isModeCommand(buf[0]) || buf[0] == oiSeekDock) {
		c.setDockAssist(false)
		c.publishHardwareState(c.telemetryFresh())
	}
	if c.docking.assist && len(buf) == 5 {
		switch buf[0] {
		case oiDriveDirect:
			left, right := c.limitAssistDrive(int(int16(binary.BigEndian.Uint16(buf[3:5]))), int(int16(binary.BigEndian.Uint16(buf[1:3]))))
			return c.adapter.DriveDirect(left, right)
		case oiDrive:
			speed := clamp(int(int16(binary.BigEndian.Uint16(buf[1:3]))), -assistSpeed, assistSpeed)
			binary.BigEndian.PutUint16(buf[1:3], uint16(int16(speed)))
		}
	}
	if err := c.adapter.SendRaw(buf); err != nil {
		return err
	}
	if len(buf) > 0 && isModeCommand(buf[0]) {
		return c.adapter.StartSensorStream()
	}
	return nil
}

func (c *WSClient) handleServoCommand(payload *servoPayload) error {
	switch {
	case payload.Angle != nil:
		return c.servo.SetAngle(*payload.Angle)
	case payload.Nudge != nil:
		return c.servo.Nudge(*payload.Nudge)
	default:
		return fmt.Errorf("servo command requires angle or nudge")
	}
}

func (c *WSClient) handleToggleCommand(name string, toggle ToggleController, payload *togglePayload) error {
	if toggle == nil {
		return fmt.Errorf("%s disabled", name)
	}
	if err := toggle.HandleAction(payload.Action); err != nil {
		return err
	}
	c.refreshState()
	return nil
}
