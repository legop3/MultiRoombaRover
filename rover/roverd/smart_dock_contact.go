package roverd

import (
	"math"
	"time"
)

func (d *smartDock) seatedOr(otherwise string) string {
	if d.seat(false) {
		return "docked"
	}
	return otherwise
}

func (d *smartDock) pushIn(line dockLine, wiggle bool) bool {
	_, why := d.track(line, 250, false, nil)
	if why == "bump" {
		d.nudge(dockSlow, dockSlow, 1500*time.Millisecond)
	}
	return d.seat(wiggle)
}

// seat makes sure a contact holds and charging starts, or feels for the contacts
// when they were only just missed. Charging itself is requested by observeDocking.
func (d *smartDock) seat(wiggle bool) bool {
	start := d.h
	turn := func(deg float64) func() bool {
		return func() bool { return d.swing(start + deg*math.Pi/180) }
	}
	steps := []func() bool{func() bool { return d.nudge(-dockSlow, -dockSlow, 260*time.Millisecond) }}
	if wiggle {
		steps = append(steps, turn(5), turn(-5), turn(0),
			func() bool { return d.nudge(dockSlow, dockSlow, 350*time.Millisecond) }, turn(5), turn(-5))
	}
	for i := 0; i < 3; i++ {
		if !d.settled() {
			d.mode(oiFull)
			for _, step := range steps {
				if step() {
					break
				}
			}
		}
		if !d.dockedNow() {
			break
		}
		for began := time.Now(); d.dockedNow() && !isCharging(d.last.ChargingState) && time.Since(began) < 10*time.Second; {
			d.step()
		}
		if d.dockedNow() {
			d.wait(1500 * time.Millisecond)
		}
		if d.dockedNow() {
			return true
		}
		d.say("contact did not hold")
	}
	if wiggle {
		d.turnTo(start)
	}
	return false
}

// settled waits for a contact, which can register a moment after the wheels stop.
func (d *smartDock) settled() bool {
	for began := time.Now(); !d.dockedNow() && time.Since(began) < 650*time.Millisecond; {
		d.step()
	}
	return d.dockedNow()
}

// Pushing against the dock overloads the wheels, which is fine for about a second.
const dockPushReadings = 15

func (d *smartDock) nudge(left, right int, limit time.Duration) bool {
	if d.dockedNow() {
		return true
	}
	d.drive(left, right)
	for began := time.Now(); !d.dockedNow() && d.stalled < dockPushReadings && time.Since(began) < limit; {
		d.step()
	}
	d.drive(0, 0)
	return d.settled()
}

// swing turns slowly while touching the dock, which moves the contacts sideways.
func (d *smartDock) swing(heading float64) bool {
	if d.dockedNow() {
		return true
	}
	turn := 1
	if wrapAngle(heading-d.h) < 0 {
		turn = -1
	}
	d.drive(-turn*dockSlow, turn*dockSlow)
	for began := time.Now(); !d.dockedNow() && d.stalled < dockPushReadings && float64(turn)*wrapAngle(heading-d.h) > 0 && time.Since(began) < 2500*time.Millisecond; {
		d.step()
	}
	d.drive(0, 0)
	return d.settled()
}
