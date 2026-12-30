package roverd

import (
	"fmt"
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
	if c.runtime.sample.ChargeSources&sourceHomeBase != 0 {
		return // changing the mode would interrupt charging
	}
	// The Roomba's own seek ignores drive commands, only a mode change ends it.
	if err := c.setOIMode(131); err != nil {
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
		d.mode(131)
		d.move(-150, dockFast, nil)
		return
	}
	// Turning the wheels has not moved the rover. Try different ways out; none of
	// them drives forward, because a cliff sensor may be what is holding it.
	d.stuckTimes++
	d.mode(132)
	turn := 1.0
	if d.stuckTimes%2 == 0 {
		turn = -1
	}
	d.turnTo(d.h + turn)
	d.move(-300, dockFast, nil)
	if d.stuckTimes >= 3 {
		d.beep(12, 60, 55, 60, 55)
		d.say("stuck, needs help. Trying again in a minute")
		d.mode(131)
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
		d.mode(131)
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
	d.mode(131)
	d.wait(300 * time.Millisecond)
	d.slip = time.Now()
	if d.last.CliffPattern != 0 {
		d.move(-450, dockFast, nil) // still on a dock's base, get clear before turning
		d.mode(131)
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
		d.mode(131)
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

// inFront is true only straight ahead of a dock: the force field alone also
// reaches its sides, but both beams overlap only in front, and the narrow left
// and right receivers only hear it when facing it.
func (d *smartDock) inFront(from time.Time) bool {
	recent := d.since(from)
	if len(recent) > 30 {
		recent = recent[len(recent)-30:]
	}
	force, both, facing := 0, 0, 0
	for _, o := range recent {
		if o.force() {
			force++
		}
		if o.side() == 'B' {
			both++
		}
		if o.ahead() {
			facing++
		}
	}
	return force >= 2 && both >= 2 && facing >= 3
}

type dockLine struct {
	axis, offset, cost float64 // direction toward the dock, and signed distance from the origin
}

// leftOf is how far the rover is to the left of the line, facing the dock.
func (d *smartDock) leftOf(l dockLine) float64 {
	return -d.x*math.Sin(l.axis) + d.y*math.Cos(l.axis) - l.offset
}

// beamLine finds the dock's center line from one place: the side receivers give
// its direction, the beam colors tell which side of the middle we are on.
func (d *smartDock) beamLine(axis float64) dockLine {
	d.slip = time.Now()
	d.sweep(axis)
	heading, ok := d.facing(d.slip, 3)
	if !ok {
		panic(dockRestart{reason: "lost the beams"})
	}
	line, ok := fitDockLine(d.since(d.slip), heading, .4, nil)
	if !ok || line.cost > 8 {
		panic(dockRestart{reason: "beams do not add up"})
	}
	d.say("beams: %.0fmm left of the line", d.leftOf(line))
	if left := d.leftOf(line); math.Abs(left) > 20 {
		d.sidestep(line.axis, left)
	}
	d.turnTo(line.axis)
	return line
}

// sweep carries the receiver across both beams. Rovers may be parked on the
// neighboring docks, so this never drives across in front of them: the receiver
// sits well ahead of the wheels, and a round rover needs no room to turn.
func (d *smartDock) sweep(axis float64) {
	for i := 0; i < 4; i++ {
		from, first := time.Now(), 1.3
		if wrapAngle(d.h-axis) < 0 {
			first = -first
		}
		d.turnTo(axis + first)
		d.turnTo(axis)
		d.turnTo(axis - first)
		green, red := 0, 0
		for _, o := range d.since(from) {
			switch o.side() {
			case 'G':
				green++
			case 'R':
				red++
			}
		}
		if d.dockedNow() || (green >= 3 && red >= 3) || green+red < 3 {
			return
		}
		// Only one color: move toward the other. Green is on the left.
		if green > red {
			d.sidestep(axis, 110)
		} else {
			d.sidestep(axis, -110)
		}
	}
}

// sidestep moves right by the given distance (left when negative): back out at an
// angle, which leads away from the neighbors, then straighten and return.
func (d *smartDock) sidestep(axis, right float64) {
	back := math.Max(90, math.Abs(right)/.7)
	lean := math.Asin(right / back)
	d.turnTo(axis + lean)
	d.move(-back, dockSpeed, nil)
	d.turnTo(axis)
	d.move(back*math.Cos(lean), dockSpeed, nil)
}

// driveToBase follows the line until the dock's base is under the nose, then gets
// centered on it. The returned line runs through the measured middle.
func (d *smartDock) driveToBase(line dockLine, dist float64) (dockLine, string) {
	d.mode(132) // safe mode takes the black base for a cliff
	at := time.Now()
	line, why := d.track(line, dist, true, func() bool { return d.overBase(at) })
	if why == "contact" {
		return line, d.seatedOr("contact lost")
	}
	if why == "bump" {
		// A dock always has its base under the nose before anything can touch.
		return line, "not a dock"
	}
	if why != "base" {
		return line, why
	}
	shifted := 0.0 // the last move, if it was only a guess
	for i := 0; i < 6; i++ {
		from := time.Now()
		right, result := d.measureBase(line.axis)
		if d.settled() {
			return line, d.seatedOr("contact lost")
		}
		if result == baseMeasured {
			d.doubts = 0
		} else {
			// A weak or dirty cliff sensor never sees its side of the base, and
			// would send us away from a dock we are lined up with. The beams are
			// too wide to tell the middle, but when they also say we are in front,
			// trying costs less than shifting again.
			d.doubts++
			if d.doubts > 1 && d.betweenBeams(from, line.axis) {
				d.say("base check disagrees with the beams, trying anyway")
				if shifted != 0 && !d.shiftOver(line.axis, -shifted) {
					return line, d.missedShift()
				}
				line.offset += d.leftOf(line)
				return line, "centered"
			}
			if result == baseUnclear {
				return line, "base not clear"
			}
		}
		d.say("base is %.0fmm to the right", right)
		line.offset += d.leftOf(line) - right
		if result == baseMeasured && math.Abs(right) <= 8 {
			d.beep(8, 76, 79)
			return line, "centered"
		}
		shifted = 0
		if result == baseSideOnly {
			shifted = right
		}
		if !d.shiftOver(line.axis, right) {
			return line, d.missedShift()
		}
	}
	return line, "could not get centered"
}

// shiftOver moves right by up to 50mm right at the dock, ending over its base again.
// Short moves, because wheels slip on a long trip out and back, which loses more
// than was measured.
func (d *smartDock) shiftOver(axis, right float64) bool {
	right = math.Max(-50, math.Min(50, right))
	d.turnTo(axis + math.Asin(right/90))
	d.move(-90, dockSpeed, nil)
	d.turnTo(axis)
	at := time.Now()
	return d.move(150, dockSpeed, func() string {
		if d.overBase(at) {
			return "base"
		}
		return ""
	}) == "base"
}

func (d *smartDock) missedShift() string {
	if d.dockedNow() {
		return d.seatedOr("contact lost")
	}
	return "base not met again"
}

// betweenBeams is true when both beams were heard with the nose on the axis.
func (d *smartDock) betweenBeams(from time.Time, axis float64) bool {
	both, heard := 0, 0
	for _, o := range d.since(from) {
		if o.side() != 0 && math.Abs(wrapAngle(o.h-axis)) < .1 {
			heard++
			if o.side() == 'B' {
				both++
			}
		}
	}
	return both >= 2 && both*2 > heard
}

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

// square finds the way in after a centered push did not connect. Wheels keep the
// heading well in reverse but not driving forward, so measure the base's middle,
// back straight out, and find the beams' middle from there: the line through both
// is the way in.
func (d *smartDock) square(line dockLine) (dockLine, bool) {
	d.mode(132)
	d.move(-85, dockSpeed, nil)
	d.turnTo(line.axis)
	right, result := d.measureBase(line.axis)
	if d.settled() || result != baseMeasured {
		return line, false
	}
	sin, cos := math.Sincos(line.axis)
	px, py := d.x+dockCliffAhead*cos+right*sin, d.y+dockCliffAhead*sin-right*cos
	d.mode(132)
	d.move(-300, dockSpeed, nil)
	d.slip = time.Now()
	d.sweep(line.axis)
	axis, ok := dockAxisThrough(px, py, d.since(d.slip), line.axis)
	if !ok {
		return line, false
	}
	d.say("came in %.0f degrees crooked", wrapAngle(axis-line.axis)*180/math.Pi)
	sin, cos = math.Sincos(axis)
	straight := dockLine{axis: axis, offset: -px*sin + py*cos}
	if left := d.leftOf(straight); math.Abs(left) > 8 {
		d.sidestep(axis, left)
	}
	d.turnTo(axis)
	return straight, true
}

// track follows a line to the dock, refitting it from the beams on the way when
// asked to. It ends with "contact", "base", "bump", "cliff", "distance" or "time".
func (d *smartDock) track(line dockLine, dist float64, refit bool, stop func() bool) (dockLine, string) {
	startX, startY, began, fitAt := d.x, d.y, time.Now(), time.Now()
	why := ""
	for why == "" {
		d.step()
		// With something close ahead, limits must not cut the last few cm short.
		closing, limit := d.nearest() > 90, 40*time.Second
		if closing {
			limit = time.Minute
		}
		switch {
		case d.dockedNow():
			why = "contact"
		case stop != nil && stop():
			why = "base"
		case d.hit():
			why = "bump"
		case time.Since(began) > 400*time.Millisecond && d.tripped():
			why = "cliff"
		case !closing && math.Hypot(d.x-startX, d.y-startY) >= dist:
			why = "distance"
		case time.Since(began) > limit:
			why = "time"
		}
		if why != "" {
			break
		}
		if refit && time.Since(fitAt) > 600*time.Millisecond {
			fitAt = time.Now()
			if next, ok := fitDockLine(d.since(d.slip), line.axis, .15, &line); ok && math.Abs(d.leftOf(next)-d.leftOf(line)) < 60 {
				line = next
			}
		}
		want := line.axis - math.Max(-.4, math.Min(.4, d.leftOf(line)*.006))
		off, speed := wrapAngle(want-d.h)*180/math.Pi, dockSpeed
		if d.ahead() > 130 {
			speed = dockSlow
		}
		left, right := speed, speed
		if off > 1.5 {
			left -= dockSlow
		} else if off < -1.5 {
			right -= dockSlow
		}
		if d.sent != [2]int{left, right} {
			d.drive(left, right)
		}
	}
	d.drive(0, 0)
	return line, why
}

// overBase is true once either front cliff sensor is over the dock's black base.
// Dark is judged against the floor seen just before, not a fixed brightness.
func (d *smartDock) overBase(since time.Time) bool {
	topLeft, topRight := d.floorLevels()
	left, right := 0, 0
	for _, o := range d.since(since) {
		if o.cliffLeft < topLeft {
			left++
		}
		if o.cliffRight < topRight {
			right++
		}
	}
	return left > 3 || right > 3
}

func (d *smartDock) floorLevels() (left, right float64) {
	recent := d.readings
	if len(recent) > 300 {
		recent = recent[len(recent)-300:]
	}
	for _, o := range recent {
		left, right = math.Max(left, o.cliffLeft), math.Max(right, o.cliffRight)
	}
	return left * dockBaseDark, right * dockBaseDark
}

type baseResult int

const (
	baseUnclear baseResult = iota
	baseSideOnly
	baseMeasured
)

// measureBase finds how far to the right the middle of the dock's base is, by
// turning the nose across it: each front cliff sensor crosses the base's edge on
// its side, and the middle is in between.
func (d *smartDock) measureBase(axis float64) (float64, baseResult) {
	topLeft, topRight := d.floorLevels()
	from := time.Now()
	d.turnTo(axis + .33)
	d.turnTo(axis - .33)
	d.turnTo(axis)
	seen := d.since(from)
	if len(seen) == 0 {
		return 0, baseUnclear
	}
	left, right := 0, 0
	for _, o := range seen {
		if o.cliffLeft < topLeft {
			left++
		}
		if o.cliffRight < topRight {
			right++
		}
	}
	// Only one sensor ever finding the base means it is further to that side than
	// the nose reaches: the direction is known, not the distance.
	if left > 3 && right <= 1 {
		return -50, baseSideOnly
	}
	if right > 3 && left <= 1 {
		return 50, baseSideOnly
	}
	if (left == 0 || left == len(seen)) && (right == 0 || right == len(seen)) {
		return 0, baseUnclear
	}
	first, last, bestReach, best := 0.0, 0.0, 0.0, math.MaxInt
	for y := -130.0; y <= 130; y++ {
		for reach := dockCliffAhead - 15; reach <= dockCliffAhead+15; reach += 15 {
			bad := 0
			for _, o := range seen {
				at := y + reach*math.Sin(wrapAngle(o.h-axis))
				if (o.cliffLeft < topLeft) != (at < dockBaseNear && at > -dockBaseFar) {
					bad++
				}
				if (o.cliffRight < topRight) != (at > -dockBaseNear && at < dockBaseFar) {
					bad++
				}
			}
			if bad < best {
				first, last, bestReach, best = y, y, reach, bad
			} else if bad == best && reach == bestReach {
				last = y
			}
		}
	}
	if float64(best)/float64(2*len(seen)) > .12 {
		return 0, baseUnclear
	}
	return (first + last) / 2, baseMeasured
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
			d.mode(132)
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

const dockCoastSeconds = .06 // from asking the wheels to stop until they have

func (d *smartDock) turnTo(heading float64) {
	for i := 0; i < 4 && !d.dockedNow(); i++ {
		off := wrapAngle(heading - d.h)
		size := math.Abs(off) * 180 / math.Pi
		if size < 1 {
			return
		}
		speed, turn := dockSlow, 1
		if size > 35 {
			speed = dockFast
		} else if size > 12 {
			speed = dockSpeed
		}
		if off < 0 {
			turn = -1
		}
		lead := 2 * float64(speed) / dockWheelBase * dockCoastSeconds
		d.drive(-turn*speed, turn*speed)
		began := time.Now()
		for !d.dockedNow() && float64(turn)*wrapAngle(heading-d.h) > lead && time.Since(began) < 9*time.Second && d.stalled < 2 &&
			!(time.Since(began) > 400*time.Millisecond && d.tripped()) {
			d.step()
		}
		if d.stalled >= 2 && !d.dockedNow() {
			d.drive(0, 0)
			d.slip = time.Now()
			d.comeFree(-1)
		}
		if d.tripped() {
			d.escape(120)
		}
		d.drive(0, 0)
		d.wait(250 * time.Millisecond)
	}
}

// move drives straight by dist mm, backward when negative. It ends early with
// whatever stop returns, or "contact", "bump", "cliff" or "time".
func (d *smartDock) move(dist float64, speed int, stop func() string) string {
	if math.Abs(dist) < 8 {
		return ""
	}
	if dist < 0 {
		speed = -speed
	}
	startX, startY, began, why := d.x, d.y, time.Now(), ""
	d.drive(speed, speed)
	for why == "" && math.Hypot(d.x-startX, d.y-startY) < math.Abs(dist)-math.Abs(float64(speed))*dockCoastSeconds {
		d.step()
		if time.Since(began) > 400*time.Millisecond && d.tripped() {
			d.escape(120)
			return "cliff"
		}
		switch {
		case d.dockedNow():
			why = "contact"
		case stop != nil && stop() != "":
			why = stop()
		// Nothing behind can press the bumper, but a stalled wheel tells as much.
		case d.stalled >= 2 || (dist > 0 && d.last.Bump):
			why = "bump"
		case time.Since(began) > 30*time.Second:
			why = "time"
		}
	}
	d.drive(0, 0)
	d.wait(250 * time.Millisecond)
	if why == "bump" {
		d.slip = time.Now()
		if d.stalled >= 2 {
			back := -1
			if dist < 0 {
				back = 1
			}
			d.comeFree(back)
		}
	}
	return why
}

// spin turns once around, returning when it began.
func (d *smartDock) spin() time.Time {
	for try := 0; ; try++ {
		from, start := time.Now(), d.h
		d.drive(-dockFast, dockFast)
		blocked := false
		for d.h-start < 2*math.Pi && time.Since(from) < 20*time.Second && !d.dockedNow() && !blocked {
			d.step()
			blocked = d.stalled >= 2 || (time.Since(from) > 400*time.Millisecond && d.tripped())
		}
		d.drive(0, 0)
		if !blocked || try >= 4 {
			d.wait(250 * time.Millisecond)
			return from
		}
		if d.tripped() {
			d.escape(500)
		} else {
			d.slip = time.Now()
			d.comeFree(-1)
		}
	}
}

func (d *smartDock) comeFree(direction int) {
	d.drive(direction*dockSpeed, direction*dockSpeed)
	d.wait(900 * time.Millisecond)
	d.drive(0, 0)
	d.wait(200 * time.Millisecond)
}

// tripped: safe mode drops to passive when a cliff sensor sees the black base of
// a dock, and then only accepts reversing.
func (d *smartDock) tripped() bool { return d.last.Mode == oiModePassive && !d.dockedNow() }

func (d *smartDock) escape(dist float64) {
	d.mode(131)
	d.wait(150 * time.Millisecond)
	startX, startY, began := d.x, d.y, time.Now()
	d.drive(-dockFast, -dockFast)
	for !d.dockedNow() && math.Hypot(d.x-startX, d.y-startY) < dist && time.Since(began) < time.Duration(dist*15)*time.Millisecond {
		d.step()
	}
	d.drive(0, 0)
	d.mode(131)
	d.wait(200 * time.Millisecond)
}

func (d *smartDock) dockedNow() bool { return d.last.ChargeSources&sourceHomeBase != 0 }

// hit: running into something with the frame never reaches the bumper, but the
// stalled wheel's overcurrent tells as much.
func (d *smartDock) hit() bool { return d.last.Bump || d.stalled >= 2 }

func (d *smartDock) ahead() uint16 {
	l := d.last.LightBump
	return max(l[1], l[2], l[3], l[4])
}
func (d *smartDock) nearest() uint16 { return max(d.ahead(), d.last.LightBump[0], d.last.LightBump[5]) }

// facing is the direction in which the left and right receivers heard a dock:
// the middle of the largest group, so that a second dock does not bend it.
func (d *smartDock) facing(from time.Time, least int) (float64, bool) {
	var heard []float64
	for _, o := range d.since(from) {
		if o.ahead() {
			heard = append(heard, o.h)
		}
	}
	if len(heard) < least {
		return 0, false
	}
	var best []float64
	for _, a := range heard {
		var group []float64
		for _, b := range heard {
			if math.Abs(wrapAngle(b-a)) <= 25*math.Pi/180 {
				group = append(group, b)
			}
		}
		if len(group) > len(best) {
			best = group
		}
	}
	x, y := 0.0, 0.0
	for _, h := range best {
		x, y = x+math.Cos(h), y+math.Sin(h)
	}
	return math.Atan2(y, x), true
}

func (o dockReading) force() bool {
	return o.omni == 161 || o.omni == 165 || o.omni == 169 || o.omni == 173
}
func (o dockReading) ahead() bool { return o.left > 161 || o.right > 161 }
func (o dockReading) heard() bool { return o.force() || o.side() != 0 }

// side is which beam reaches the receiver: green, red, or both.
func (o dockReading) side() byte {
	switch o.omni {
	case 164, 165:
		return 'G'
	case 168, 169:
		return 'R'
	case 172, 173:
		return 'B'
	}
	return 0
}

// beamError is how far a reading is on the wrong side of a center line, given how
// far left of that line it was taken. Stray reflections must not dominate.
func beamError(side byte, left float64) float64 {
	wrong := 0.0
	switch side {
	case 'G':
		wrong = dockBeamHalf - left
	case 'R':
		wrong = left + dockBeamHalf
	case 'B':
		wrong = math.Abs(left) - dockBeamHalf
	}
	return math.Max(0, math.Min(60, wrong))
}

type beamPoint struct {
	x, y float64
	side byte
}

func beamPoints(readings []dockReading) []beamPoint {
	var points []beamPoint
	for _, o := range readings {
		if side := o.side(); side != 0 {
			points = append(points, beamPoint{o.x + dockReceiverAhead*math.Cos(o.h), o.y + dockReceiverAhead*math.Sin(o.h), side})
		}
	}
	return points
}

// fitDockLine finds the center line that puts the fewest readings on the wrong
// side, trying every direction around the guess and staying close to it.
func fitDockLine(readings []dockReading, guess, spread float64, near *dockLine) (dockLine, bool) {
	points := beamPoints(readings)
	if near != nil {
		sin, cos := math.Sincos(near.axis)
		kept := points[:0]
		for _, p := range points {
			if math.Abs(-p.x*sin+p.y*cos-near.offset) < dockLane {
				kept = append(kept, p)
			}
		}
		points = kept
	}
	if n := len(points); n > 200 { // enough, and keeps this quick on a Pi Zero
		thinned := make([]beamPoint, 200)
		for i := range thinned {
			thinned[i] = points[i*n/200]
		}
		points = thinned
	}
	if len(points) < 10 {
		return dockLine{}, false
	}
	best, across := dockLine{cost: math.Inf(1)}, make([]float64, len(points))
	try := func(axis float64) {
		sin, cos := math.Sincos(axis)
		low, high := math.Inf(1), math.Inf(-1)
		for i, p := range points {
			across[i] = -p.x*sin + p.y*cos
			low, high = math.Min(low, across[i]), math.Max(high, across[i])
		}
		cost := func(offset float64) (sum float64) {
			for i, p := range points {
				sum += beamError(p.side, across[i]-offset)
			}
			return sum
		}
		// Coarse first, then close in on the best offset.
		offset, least := low, math.Inf(1)
		for c := low; c <= high; c += 20 {
			if k := cost(c); k < least {
				offset, least = c, k
			}
		}
		low, high = offset-20, offset+20
		for i := 0; i < 8; i++ {
			a, b := low+(high-low)/3, high-(high-low)/3
			if cost(a) < cost(b) {
				high = b
			} else {
				low = a
			}
		}
		offset = (low + high) / 2
		off := (axis - guess) / .12
		if k := cost(offset)/float64(len(points)) + off*off; k < best.cost {
			best = dockLine{axis: axis, offset: offset, cost: k}
		}
	}
	for a := guess - spread; a <= guess+spread; a += .035 {
		try(a)
	}
	middle := best.axis
	for a := middle - .03; a <= middle+.03; a += .01 {
		try(a)
	}
	return best, true
}

// dockAxisThrough is the direction of the center line, given one point on it. When
// several directions fit equally well, the middle of them is taken.
func dockAxisThrough(x, y float64, readings []dockReading, guess float64) (float64, bool) {
	points := beamPoints(readings)
	if len(points) < 10 {
		return 0, false
	}
	var angles, costs []float64
	best := math.Inf(1)
	for a := guess - .5; a <= guess+.5; a += .01 {
		sin, cos := math.Sincos(a)
		sum := 0.0
		for _, p := range points {
			sum += beamError(p.side, -(p.x-x)*sin+(p.y-y)*cos)
		}
		sum /= float64(len(points))
		angles, costs = append(angles, a), append(costs, sum)
		best = math.Min(best, sum)
	}
	if best > 12 {
		return 0, false
	}
	first, last := math.Inf(1), math.Inf(-1)
	for i, a := range angles {
		if costs[i] < best+.5 {
			first, last = math.Min(first, a), math.Max(last, a)
		}
	}
	return (first + last) / 2, true
}

func wrapAngle(a float64) float64 { return math.Atan2(math.Sin(a), math.Cos(a)) }

const (
	dockWheelBase  = 235.0
	dockMMPerCount = math.Pi * 72 / 508.8
)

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
		left := float64(int16(s.LeftEncoder-d.last.LeftEncoder)) * dockMMPerCount
		right := float64(int16(s.RightEncoder-d.last.RightEncoder)) * dockMMPerCount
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
func (d *smartDock) touching() bool { return d.c.runtime.sample.ChargeSources&sourceHomeBase != 0 }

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
