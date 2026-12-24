package companion

import "embed"

//go:embed all:web THIRD_PARTY.txt
var Web embed.FS
