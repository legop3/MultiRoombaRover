package roverd

import (
	"fmt"
	"math"
	"time"
)

const dockWheelBase = 235.0 // distance between the wheels (mm)

func (d *smartDock) wait(duration time.Duration) {
	for began := time.Now(); time.Since(began) < duration; {
		d.step()
	}
}

// step waits for the next sensor sample and updates everything derived from it.
func (d *smartDock) step() {
	select {
	case <-d.stop:
		panic(dockStopped{})
	case s := <-d.samples:
		d.observe(s)
	case <-time.After(time.Second):
		// Driving on without sensors is the one thing not to do. The Roomba's own
		// seek works without us until they are back.
		if d.seen {
			d.seen = false
			d.drive(0, 0)
			panic(dockRestart{reason: "no sensor data"})
		}
	}
}

func (d *smartDock) observe(s SensorSample) {
	if d.seen {
		left := float64(int16(s.LeftEncoder-d.last.LeftEncoder)) * wheelMMPerCount
		right := float64(int16(s.RightEncoder-d.last.RightEncoder)) * wheelMMPerCount
		turned := (right - left) / dockWheelBase
		d.x += (left + right) / 2 * math.Cos(d.h+turned/2)
		d.y += (left + right) / 2 * math.Sin(d.h+turned/2)
		d.h += turned
	}
	d.last, d.seen = s, true
	now := time.Now()
	if !s.WheelDrop {
		d.droppedAt = time.Time{}
	} else if d.droppedAt.IsZero() {
		d.droppedAt = now
	} else if !d.lifted && now.Sub(d.droppedAt) > 300*time.Millisecond {
		// It may be put down anywhere, so nothing measured so far counts anymore.
		// Bumps in the floor also drop a wheel, but only for a moment.
		d.lifted = true
		panic(dockRestart{reason: "picked up"})
	}
	// Samples arrive much faster than the readings change; the counts used
	// throughout are tuned to this rate.
	if n := len(d.readings); n > 0 && now.Sub(d.readings[n-1].t) < dockReadingInterval {
		return
	}
	if s.WheelOvercurrent {
		d.stalled++
	} else {
		d.stalled = 0
	}
	if len(d.readings) >= 4000 {
		d.readings = append([]dockReading(nil), d.readings[2000:]...)
	}
	d.readings = append(d.readings, dockReading{
		t: now, x: d.x, y: d.y, h: d.h, omni: s.IROmni, left: s.IRLeft, right: s.IRRight,
		cliffLeft: float64(s.CliffFrontLeft), cliffRight: float64(s.CliffFrontRight),
	})
}

func (d *smartDock) since(from time.Time) []dockReading {
	i := len(d.readings)
	for i > 0 && !d.readings[i-1].t.Before(from) {
		i--
	}
	return d.readings[i:]
}

// locked writes to the Roomba, unless somebody else took over in the meantime.
func (d *smartDock) locked(write func() error) {
	d.c.commandMu.Lock()
	if d.c.docking.smart != d || d.c.stopping.Load() {
		d.c.commandMu.Unlock()
		panic(dockStopped{})
	}
	err := write()
	d.c.commandMu.Unlock()
	if err != nil {
		panic(dockRestart{reason: fmt.Sprintf("Roomba not reachable: %v", err)})
	}
}

// On the dock, movement or a mode change would undo the contact or the charging.
func (d *smartDock) touching() bool { return d.c.runtime.sample.docked() }

func (d *smartDock) drive(left, right int) {
	d.locked(func() error {
		if d.touching() && (left != 0 || right != 0) {
			return nil
		}
		d.sent = [2]int{left, right}
		return d.c.adapter.DriveDirect(left, right)
	})
}

func (d *smartDock) mode(mode byte) {
	d.locked(func() error {
		if d.touching() {
			return nil
		}
		return d.c.setOIMode(mode)
	})
	d.wait(100 * time.Millisecond)
}

func (d *smartDock) seekDock() { d.locked(d.c.adapter.SeekDock) }

func (d *smartDock) beep(duration int, notes ...int) {
	d.locked(func() error { d.c.dockBeep(0, duration, notes...); return nil })
}

func (d *smartDock) say(format string, args ...any) {
	d.c.log.Printf("dock: "+format, args...)
}

func wrapAngle(a float64) float64 { return math.Atan2(math.Sin(a), math.Cos(a)) }
