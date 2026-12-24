//go:build phoneintegration

package companion

import _ "embed"

//go:embed dist/phone-mod.zip
var GameBundle []byte
