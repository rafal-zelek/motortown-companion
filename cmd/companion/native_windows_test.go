package main

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"
)

func TestLiveGPS(t *testing.T) {
	if os.Getenv("MT_TEST_LIVE") != "1" {
		t.Skip()
	}
	routes := readNavigation()
	if len(routes) == 0 {
		t.Fatal("no active game routes")
	}
	b, _ := json.Marshal(routes)
	fmt.Println(string(b))
}
