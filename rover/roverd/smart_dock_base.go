package roverd

import (
	"math"
	"time"
)

// driveToBase follows the line until the dock's base is under the nose, then gets
// centered on it. The returned line runs through the measured middle.
func (d *smartDock) driveToBase(line dockLine, dist float64) (dockLine, string) {
	d.mode(oiFull) // safe mode takes the black base for a cliff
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

// square finds the way in after a centered push did not connect. Wheels keep the
// heading well in reverse but not driving forward, so measure the base's middle,
// back straight out, and find the beams' middle from there: the line through both
// is the way in.
func (d *smartDock) square(line dockLine) (dockLine, bool) {
	d.mode(oiFull)
	d.move(-85, dockSpeed, nil)
	d.turnTo(line.axis)
	right, result := d.measureBase(line.axis)
	if d.settled() || result != baseMeasured {
		return line, false
	}
	sin, cos := math.Sincos(line.axis)
	px, py := d.x+dockCliffAhead*cos+right*sin, d.y+dockCliffAhead*sin-right*cos
	d.mode(oiFull)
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
