package roverd

import (
	"math"
	"time"
)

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
	d.mode(oiSafe)
	d.wait(150 * time.Millisecond)
	startX, startY, began := d.x, d.y, time.Now()
	d.drive(-dockFast, -dockFast)
	for !d.dockedNow() && math.Hypot(d.x-startX, d.y-startY) < dist && time.Since(began) < time.Duration(dist*15)*time.Millisecond {
		d.step()
	}
	d.drive(0, 0)
	d.mode(oiSafe)
	d.wait(200 * time.Millisecond)
}

// hit: running into something with the frame never reaches the bumper, but the
// stalled wheel's overcurrent tells as much.
func (d *smartDock) hit() bool { return d.last.Bump || d.stalled >= 2 }

func (d *smartDock) ahead() uint16 {
	l := d.last.LightBump
	return max(l[1], l[2], l[3], l[4])
}

func (d *smartDock) nearest() uint16 { return max(d.ahead(), d.last.LightBump[0], d.last.LightBump[5]) }
