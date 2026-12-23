"""Generate a Homebrew formula from the four release archives."""
import hashlib
import pathlib
import re
import sys

version = sys.argv[1]
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[1-9][0-9]*)?", version):
    sys.exit("Invalid version")
base = version.split("-")[0]
rc = base != version
suffix = "Rc" if rc else ""
binary = "motortown-companion-rc" if rc else "motortown-companion"
repo = "https://github.com/rafal-zelek/motortown-companion"
print(f'''class MotortownCompanion{suffix} < Formula
  desc "Second-screen GPS for Motor Town: Behind The Wheel"
  homepage "{repo}"
  version "{version}"
  license "MIT"
''')
for os, system in [("darwin", "macos"), ("linux", "linux")]:
    print(f"  on_{system} do")
    for arch, cpu in [("arm64", "arm"), ("amd64", "intel")]:
        archive = pathlib.Path(f"motortown-companion_{base}_{os}-{arch}.tar.gz")
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        print(f'''    on_{cpu} do
      url "{repo}/releases/download/v{version}/{archive}"
      sha256 "{digest}"
    end''')
    print("  end\n")
print('''  def install
    bin.install "motortown-companion" => "BINARY"
    doc.install "THIRD_PARTY.txt"
  end

  test do
    assert_match "Local UDP", shell_output("#{bin}/BINARY -help 2>&1")
  end
end'''.replace("BINARY", binary))
