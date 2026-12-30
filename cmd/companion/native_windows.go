package main

import (
	"bytes"
	"encoding/binary"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"golang.org/x/sys/windows"
	"math"
	"strings"
	"time"
	"unsafe"
)

// Jeju local player, Motor Town supported Steam builds. All offsets are
// relative to the live module or to a validated parent object.
const (
	motorTownImage = "MotorTown-Win64-Shipping.exe"
	engineRVA      = 0xa4221e8
	imageStamp     = 0x80c3b4db
	imageSize      = 0xb047000
	slotCount      = 90
	slotSize       = 184
	pointSize      = 128
)

type gameMemory struct {
	handle windows.Handle
	engine uintptr
}

func (h gameMemory) read(a uintptr, n int) []byte {
	if a < 65536 || n < 1 || n > 1000000 {
		return nil
	}
	buf := make([]byte, n)
	var got uintptr
	if windows.ReadProcessMemory(h.handle, a, &buf[0], uintptr(n), &got) != nil || int(got) != n {
		return nil
	}
	return buf
}

var le = binary.LittleEndian

func (h gameMemory) ptr(a, offset uintptr) uintptr {
	if a < 65536 {
		return 0
	}
	if b := h.read(a+offset, 8); b != nil {
		return uintptr(le.Uint64(b))
	}
	return 0
}
func (h gameMemory) num(a, offset uintptr) uint32 {
	if a < 65536 {
		return 0
	}
	if b := h.read(a+offset, 4); b != nil {
		return le.Uint32(b)
	}
	return 0
}
func (h gameMemory) navigation(base uintptr) (uintptr, uintptr) {
	engine := h.ptr(base, h.engine)
	viewport := h.ptr(engine, 0xbd0)
	world := h.ptr(viewport, 0x78)
	instance := h.ptr(viewport, 0x80)
	if instance == 0 || h.ptr(world, 0x1d8) != instance || h.num(instance, 0x40) != 1 {
		return 0, 0
	}
	player := h.ptr(h.ptr(instance, 0x38), 0)
	pc := h.ptr(player, 0x30)
	nav := h.ptr(pc, 0x1110)
	if pc == 0 || h.ptr(nav, 0x58) != pc || h.num(nav, 0x68) != slotCount || h.num(nav, 0x6c) < slotCount {
		return 0, 0
	}
	return h.ptr(nav, 0x60), pc
}
func xyz(b []byte) routing.Point {
	return routing.Point{math.Float64frombits(le.Uint64(b)), math.Float64frombits(le.Uint64(b[8:])), math.Float64frombits(le.Uint64(b[16:]))}
}
func inWorld(p routing.Point) bool {
	return p[0] >= -1280000 && p[0] < 920000 && p[1] >= -320000 && p[1] < 1880000 && math.Abs(p[2]) <= 100000
}

func (h gameMemory) engineOffset(base uintptr, moduleSize uint32) uintptr {
	pe := uintptr(h.num(base, 0x3c))
	if pe < 64 || pe > 4096 || h.num(base, pe+80) != moduleSize {
		return 0
	}
	stamp := h.num(base, pe+8)
	switch {
	case stamp == imageStamp && moduleSize == imageSize:
		return engineRVA
	case stamp == 0x28164b43 && moduleSize == 0xb045000:
		return 0xa4201e8
	}
	return 0
}

func (h gameMemory) snapshot(base uintptr) []gameRoute {
	slots, pc := h.navigation(base)
	if slots == 0 {
		return nil
	}
	// Controller.DrivingAI stores the destination even after disengaging.
	// Only use this hint together with UDP autopilot_mode == 2.
	var aiTarget *routing.Point
	if ai := h.ptr(pc, 0x1078); ai != 0 {
		if raw := h.read(ai+0x1b8, 24); raw != nil {
			v := xyz(raw)
			if inWorld(v) && v != (routing.Point{}) {
				aiTarget = &v
			}
		}
	}
	data := h.read(slots, slotCount*slotSize)
	if data == nil {
		return nil
	}
	var routes []gameRoute
	for i := 0; i < slotCount; i++ {
		d := data[i*slotSize:]
		// The game keeps old geometry in disabled slots.
		if d[4] != 1 || d[0x39] != 1 {
			continue
		}
		n, capacity := int(le.Uint32(d[96:])), int(le.Uint32(d[100:]))
		if n < 2 || n > capacity || capacity > 7812 {
			continue
		}
		dest := xyz(d[32:])
		metres := float64(math.Float32frombits(le.Uint32(d[104:]))) / 100
		if !inWorld(dest) || !(metres >= 0 && metres < 1e6) {
			continue
		}
		points := h.read(uintptr(le.Uint64(d[88:])), n*pointSize)
		if points == nil || !bytes.Equal(d[4:108], h.read(slots+uintptr(i*slotSize+4), 104)) {
			continue
		}
		r := gameRoute{Slot: i, AITarget: aiTarget != nil && routing.Distance(*aiTarget, dest) < 100, Native: &metres, Dest: &dest}
		length := 0.
		for j := 0; j < n; j++ {
			p := points[j*pointSize:]
			v := xyz(p[16:])
			if !inWorld(v) {
				break
			}
			if j > 0 {
				last := r.Points[j-1]
				length += math.Hypot(routing.Distance(last, v), last[2]-v[2])
			}
			r.Points = append(r.Points, v)
			r.IDs = append(r.IDs, int(int32(le.Uint32(p[88:]))))
		}
		if len(r.Points) == n && math.Abs(length/100-metres) < math.Max(.1, metres*1e-5) {
			routes = append(routes, r)
		}
	}
	if current, owner := h.navigation(base); current != slots || owner != pc {
		return nil
	}
	return routes
}
func gamePID() uint32 {
	list, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(list)
	var p windows.ProcessEntry32
	p.Size = uint32(unsafe.Sizeof(p))
	var pid uint32
	for err = windows.Process32First(list, &p); err == nil; err = windows.Process32Next(list, &p) {
		if strings.EqualFold(windows.UTF16ToString(p.ExeFile[:]), motorTownImage) {
			if pid != 0 {
				return 0
			}
			pid = p.ProcessID
		}
	}
	return pid
}

// The route is read every 400 ms. Listing all processes that often is waste.
// A stale ID fails the checks below.
var recentPID brief[uint32]

func withLocalGame(fn func(gameMemory, uintptr)) {
	pid := recentPID.get(2*time.Second, gamePID)
	if pid == 0 {
		return
	}
	h, err := windows.OpenProcess(windows.PROCESS_VM_READ, false, pid)
	if err != nil {
		return
	}
	defer windows.CloseHandle(h)
	list, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPMODULE, pid)
	if err != nil {
		return
	}
	defer windows.CloseHandle(list)
	m := windows.ModuleEntry32{Size: uint32(windows.SizeofModuleEntry32)}
	if windows.Module32First(list, &m) != nil || !strings.EqualFold(windows.UTF16ToString(m.Module[:]), motorTownImage) {
		return
	}
	mem := gameMemory{handle: h}
	mem.engine = mem.engineOffset(m.ModBaseAddr, m.ModBaseSize)
	if mem.engine != 0 {
		fn(mem, m.ModBaseAddr)
	}
}
func readNavigation() (routes []gameRoute) {
	withLocalGame(func(h gameMemory, base uintptr) { routes = h.snapshot(base) })
	return
}

func init() {
	localNavigationReady = func() (ready bool) {
		withLocalGame(func(h gameMemory, base uintptr) { slots, pc := h.navigation(base); ready = slots != 0 && pc != 0 })
		return
	}
	nativeGPS = readNavigation
	canPlaceWaypoint = func() (allowed bool) {
		withLocalGame(func(h gameMemory, base uintptr) {
			slots, pc := h.navigation(base)
			allowed = slots != 0 && pc != 0
		})
		return
	}
}
