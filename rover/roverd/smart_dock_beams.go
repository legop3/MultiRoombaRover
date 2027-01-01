package roverd

import (
	"math"
	"time"
)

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

type dockLine struct {
	axis, offset, cost float64 // direction toward the dock, and signed distance from the origin
}

// leftOf is how far the rover is to the left of the line, facing the dock.
func (d *smartDock) leftOf(l dockLine) float64 {
	return -d.x*math.Sin(l.axis) + d.y*math.Cos(l.axis) - l.offset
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
