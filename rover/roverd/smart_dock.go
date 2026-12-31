package roverd

import (
	"math"
	"runtime/debug"
	"time"
)

// Self-docking. The Roomba's own seek is good at finding a dock and getting in
// front of it, but near the dock its two beams overlap over several centimeters
// while the contacts only meet within one or two. So the seek does the finding,
// and this takes over once the rover is in front:
//
//  1. turn in place to find the dock's center line from its beams
//  2. drive in along that line until the dock's black base is under the nose
//  3. turn the nose across the base to measure where its middle is, shift over
//  4. drive on until the contacts meet
//
// Everything is measured fresh each time. There are no offsets for particular
// rovers, only dimensions shared by every Roomba and dock.
//
// It keeps trying until the rover is docked or somebody stops it. The steps run
// in order on one goroutine, which waits for sensor samples and takes commandMu
// only while writing to the Roomba.
type smartDock struct {
	c       *WSClient
	samples chan SensorSample
	stop    chan struct{}

	last       SensorSample
	seen       bool
	x, y, h    float64 // position by wheel encoders: mm, and radians to the left
	readings   []dockReading
	stalled    int // consecutive readings with a wheel overcurrent
	droppedAt  time.Time
	lifted     bool
	slip       time.Time // wheels skidded then, earlier positions do not fit later ones
	sent       [2]int
	stuckTimes int
	doubts     int // base scans in a row that did not find both of its sides
}

type dockReading struct {
	t                     time.Time
	x, y, h               float64
	omni, left, right     byte
	cliffLeft, cliffRight float64
}

// Reasons to abandon the current steps, thrown as panics from deep inside them
// and caught in run, so that every movement can simply wait for the next sample.
type dockStopped struct{} // somebody else controls the rover now

type dockRestart struct {
	reason string
	stuck  bool
}

const (
	dockReadingInterval = 45 * time.Millisecond
	dockReceiverAhead   = 142.0 // omni IR receiver ahead of the wheel axis (mm)
	dockCliffAhead      = 165.0 // front cliff sensors ahead of the wheel axis (mm)
	// How far off center each front cliff sensor still sees the base (mm):
	// barely past the middle on its own side, far on the other.
	dockBaseNear = 4.0
	dockBaseFar  = 124.0
	// Docks in a row send identical codes. A rover's width is as close as they
	// can stand, so only readings within half of that belong to this one.
	dockLane = 175.0
	// The base only has to be clearly darker than the floor next to it: some
	// front cliff sensors still read four fifths of their floor level over it.
	dockBaseDark = .86
	dockBeamHalf = 25.0 // half the width of the overlap of both beams (mm)
	dockSlow     = 28   // the slowest speed the wheels really hold (mm/s)
	dockSpeed    = 57
	dockFast     = 114
)

// Must run under commandMu, like the other docking entry points.
func (c *WSClient) startSmartDock() {
	if c.docking.smart != nil || !c.cfg.SmartDocking {
		return // when switched off, callers still send the Roomba's own seek
	}
	d := &smartDock{c: c, samples: make(chan SensorSample, 32), stop: make(chan struct{})}
	c.docking.smart = d
	c.docking.knockedOff = false
	c.log.Printf("dock: started")
	go d.run()
}

// Must run under commandMu. Leaves the rover standing still in safe mode.
func (c *WSClient) stopSmartDock() {
	d := c.docking.smart
	if d == nil {
		return
	}
	c.docking.smart = nil
	close(d.stop)
	c.log.Printf("dock: stopped")
	if c.runtime.sample.docked() {
		return // changing the mode would interrupt charging
	}
	// The Roomba's own seek ignores drive commands, only a mode change ends it.
	if err := c.setOIMode(oiSafe); err != nil {
		c.log.Printf("dock stop: %v", err)
	}
	if err := c.adapter.DriveDirect(0, 0); err != nil {
		c.log.Printf("dock stop: %v", err)
	}
}

func (d *smartDock) run() {
	defer func() {
		// A mistake in here must not take roverd down or leave the rover standing.
		if r := recover(); r != nil {
			if _, stopped := r.(dockStopped); stopped {
				return
			}
			d.c.log.Printf("dock: failed, leaving it to the Roomba: %v\n%s", r, debug.Stack())
			d.c.commandMu.Lock()
			defer d.c.commandMu.Unlock()
			if d.c.docking.smart == d {
				d.c.docking.smart = nil
				if !d.c.stopping.Load() {
					_ = d.c.adapter.SeekDock()
				}
			}
		}
	}()
	began := time.Now()
	for !d.attempt() {
	}
	d.locked(func() error {
		d.c.docking.smart = nil
		d.c.log.Printf("dock: docked after %.0fs, charging=%v", time.Since(began).Seconds(), isCharging(d.last.ChargingState))
		return nil
	})
}

// attempt runs one whole try from finding a dock to charging. After a failure it
// leaves the rover ready for the next one.
func (d *smartDock) attempt() (done bool) {
	defer func() {
		r := recover()
		if r == nil {
			return
		}
		restart, ok := r.(dockRestart)
		if !ok {
			panic(r)
		}
		d.say("%s, starting over", restart.reason)
		done = false
		d.recoverFrom(restart)
	}()
	if !d.seen {
		d.step()
	}
	for !d.seen || d.lifted {
		// Also while held in the air: be on the way as soon as the wheels touch the floor.
		d.seekDock()
		d.wait(2 * time.Second)
		d.lifted = d.seen && d.last.WheelDrop
	}
	if d.dockedNow() {
		return d.seat(false)
	}
	return d.dock()
}

func (d *smartDock) recoverFrom(restart dockRestart) {
	defer func() {
		// Whatever goes wrong while getting clear, the next attempt starts fresh anyway.
		if r := recover(); r != nil {
			if _, ok := r.(dockRestart); !ok {
				panic(r)
			}
		}
	}()
	if !d.seen || d.lifted || d.dockedNow() {
		return
	}
	if !restart.stuck {
		d.mode(oiSafe)
		d.move(-150, dockFast, nil)
		return
	}
	// Turning the wheels has not moved the rover. Try different ways out; none of
	// them drives forward, because a cliff sensor may be what is holding it.
	d.stuckTimes++
	d.mode(oiFull)
	turn := 1.0
	if d.stuckTimes%2 == 0 {
		turn = -1
	}
	d.turnTo(d.h + turn)
	d.move(-300, dockFast, nil)
	if d.stuckTimes >= 3 {
		d.beep(12, 60, 55, 60, 55)
		d.say("stuck, needs help. Trying again in a minute")
		d.mode(oiSafe)
		d.wait(time.Minute)
	}
}

func (d *smartDock) dock() bool {
	axis := d.find()
	if d.dockedNow() {
		return d.seat(true)
	}
	notDock := 0
	for try := 1; try <= 5; try++ {
		line := d.beamLine(axis)
		line, why := d.driveToBase(line, 900)
		for push := 1; push <= 3 && why == "centered"; push++ {
			if d.pushIn(line, push == 3) {
				return true
			}
			// Centered but no contact means coming in at an angle: find out by
			// how much and come in again.
			straight, ok := d.square(line)
			if d.dockedNow() && d.seat(false) {
				return true
			}
			if !ok {
				break
			}
			line, why = d.driveToBase(straight, 500)
		}
		if why == "docked" {
			return true
		}
		if why == "not a dock" {
			if notDock++; notDock >= 2 {
				panic(dockRestart{reason: "bumping something that is not a dock"})
			}
		}
		d.say("missed: %s", why)
		axis = line.axis
		d.mode(oiSafe)
		if d.last.CliffPattern != 0 {
			d.escape(120)
		}
		d.move(-350, dockFast, nil)
		d.turnTo(axis)
	}
	panic(dockRestart{reason: "too many misses here"})
}

// find lets the Roomba seek until it is in front of a dock, backs up to where the
// beams are wide enough to measure, and returns the direction to the dock.
func (d *smartDock) find() float64 {
	d.mode(oiSafe)
	d.wait(300 * time.Millisecond)
	d.slip = time.Now()
	if d.last.CliffPattern != 0 {
		d.move(-450, dockFast, nil) // still on a dock's base, get clear before turning
		d.mode(oiSafe)
	}
	began := time.Now()
	if heading, ok := d.facing(d.spin(), 3); ok {
		d.turnTo(heading)
	}
	// Seeking wanders off when it only catches a glimpse of a dock, so remember
	// where one was last heard and return there.
	spot, spotKnown, spotAt := dockReading{}, false, time.Now()
	for _, o := range d.since(d.slip) {
		if o.heard() {
			spot, spotKnown = o, true
		}
	}
	returns, stucks := 0, 0
	from := time.Now()
	for {
		d.seekDock()
		from = time.Now()
		stillX, stillY, stillH, stillAt := d.x, d.y, d.h, from
		spotAt = from
		stuck, lost := false, false
		for !d.dockedNow() && !d.inFront(from) {
			d.step()
			if time.Since(began) > 5*time.Minute {
				panic(dockRestart{reason: "no dock found yet"})
			}
			if len(d.readings) > 0 {
				if o := d.readings[len(d.readings)-1]; o.heard() {
					spot, spotKnown, spotAt = o, true, time.Now()
				}
			}
			if spotKnown && returns < 4 && time.Since(spotAt) > 8*time.Second && math.Hypot(d.x-spot.x, d.y-spot.y) > 700 {
				lost = true
				break
			}
			if math.Hypot(d.x-stillX, d.y-stillY)+200*math.Abs(wrapAngle(d.h-stillH)) > 30 {
				stillX, stillY, stillH, stillAt = d.x, d.y, d.h, time.Now()
			}
			if time.Since(stillAt) > 6*time.Second {
				stuck = true
				break
			}
		}
		if d.dockedNow() {
			return d.h
		}
		d.mode(oiSafe)
		d.drive(0, 0)
		d.wait(300 * time.Millisecond)
		if lost {
			returns++
			far := math.Hypot(d.x-spot.x, d.y-spot.y)
			d.say("lost the dock, going back %.0fmm to where it was heard", far)
			d.turnTo(math.Atan2(spot.y-d.y, spot.x-d.x))
			d.move(far, 200, func() string {
				if d.inFront(from) {
					return "in front"
				}
				return ""
			})
			if heading, ok := d.facing(d.spin(), 3); ok {
				d.turnTo(heading)
			}
			continue
		}
		if !stuck {
			break
		}
		if stucks++; stucks > 3 {
			panic(dockRestart{reason: "not getting anywhere", stuck: true})
		}
		if d.last.CliffPattern != 0 {
			d.escape(500)
		} else {
			d.move(-300, dockFast, nil)
		}
	}
	d.stuckTimes = 0
	d.say("in front of a dock after %.0fs", time.Since(began).Seconds())
	if d.last.CliffPattern != 0 {
		d.escape(300)
	}
	if recent := time.Now().Add(-3 * time.Second); recent.After(from) {
		from = recent
	}
	axis, ok := d.facing(from, 1)
	if !ok {
		axis = d.h
	}
	d.turnTo(axis)
	d.move(-350, dockFast, nil)
	return axis
}

func (d *smartDock) dockedNow() bool { return d.last.docked() }
