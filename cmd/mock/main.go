// Sends a generated Jeju drive through the real UDP transport.
package main

import (
	_ "embed"
	"encoding/binary"
	"encoding/hex"
	"flag"
	"fmt"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"math"
	"net"
	"strings"
	"time"
)

//go:embed sample.hex
var sample string

func main() {
	target := flag.String("target", "127.0.0.1:33340", "Companion UDP address")
	flag.Parse()
	addr, err := net.ResolveUDPAddr("udp4", *target)
	if err != nil {
		panic(err)
	}
	out, err := net.ListenUDP("udp4", nil)
	if err != nil {
		panic(err)
	}
	defer out.Close()
	b, err := hex.DecodeString(strings.Join(strings.Fields(sample), ""))
	if err != nil || len(b) != 858 {
		panic("invalid sample")
	}
	g := routing.Load()
	route := g.Plan(routing.Point{-27019, -116946, 0}, routing.Point{358652, 1422084, 0}, 0)
	if route == nil {
		panic("missing demo route")
	}
	fmt.Println("Driving", route.Meters, "m")
	put := func(i int, v float64) { binary.LittleEndian.PutUint32(b[i:], math.Float32bits(float32(v))) }
	le := binary.LittleEndian
	le.PutUint32(b[145:], 2)
	b[163] = 0
	put(234, -1)
	start := time.Now()
	tick := time.NewTicker(time.Second / 60)
	defer tick.Stop()
	const speed = 1500.
	segment := 0
	offset := 0.
	last := start
	for frame := uint32(0); ; frame++ {
		now := <-tick.C
		offset += now.Sub(last).Seconds() * speed
		last = now
		for {
			a, c := route.Points[segment], route.Points[segment+1]
			length := routing.Distance(a, c)
			if offset >= length {
				offset -= length
				segment = (segment + 1) % (len(route.Points) - 1)
				continue
			}
			le.PutUint64(b[8:], uint64(now.Sub(start).Microseconds()))
			le.PutUint32(b[16:], frame)
			yaw := math.Atan2(c[1]-a[1], c[0]-a[0])
			for i := range a {
				put(32+4*i, a[i]+(c[i]-a[i])*offset/length)
				put(60+4*i, (c[i]-a[i])*speed/length)
			}
			put(44, 0)
			put(48, 0)
			put(52, math.Sin(yaw/2))
			put(56, math.Cos(yaw/2))
			put(72, speed)
			put(76, 0)
			put(80, 0)
			put(124, speed*.036)
			put(230, math.Round(g.Nodes[route.IDs[segment]].Speed*.036))
			if _, err := out.WriteToUDP(b, addr); err != nil {
				panic(err)
			}
			break
		}
	}
}
