# /// script
# requires-python = ">=3.11"
# dependencies = ["pefile==2024.8.26", "capstone==5.0.6"]
# ///
"""Writes what MTNav.dll needs to find its four game functions, and checks a game exe.

MTNav.dll finds the functions at every game start by the patterns in
mod/patterns.txt (installed next to the library): the whole body of each
function with every relative call, jump and RIP-relative displacement masked
out. An update that only moves code needs nothing. The exe files are the
owner's own copies and stay outside the repository.

  uv run tools/game_profile.py scan <exe>...
      What the mod would do in this exe: each function must have exactly one
      place. Prints the addresses. Nothing is written.
  uv run tools/game_profile.py add <steam build> <exe> [--ref <exe of a stored build>]
      Records a tested build in tools/game_builds.json (the name shown in
      status.json, its addresses and body hashes for the tests) and renders
      src/game_builds.hpp. A new build needs --ref: the functions are found by
      comparing bodies with the reference, the functions they call are compared
      two levels deep, and the three reflected offsets are read from the exe.
  uv run tools/game_profile.py patterns <exe of a stored build>...
      Writes patterns.txt from the bodies in these exes, the first exe first;
      equal bodies give one line.
  uv run tools/game_profile.py check <exe>...   every exe must equal a stored row
  uv run tools/game_profile.py render [--check] writes (or compares) the header;
      --check also compares patterns.txt with the body hashes in the store

After a game update: scan the new exe. All four found: the mod works as it is;
record the build with add, add its SHA-256 to client_exes in
creator-release.toml. A function missing: add stops as well, because the body
changed. Then its arguments or the structures it touches may have changed: read
the mod's code against the new exe first, and only then write the new body into
the table and patterns.txt. This script has no switch for that on purpose:
extend it when the case is real and the change is understood.
No DLL build in either case.

An offset is looked up by the property's name inside the class whose ordered
list of property names is the same as in the reference exe. main.lua reads the
same offsets from the running game; the ones rendered here are its fallback.
"""
import argparse, hashlib, json, struct, sys
from pathlib import Path

here = Path(__file__).resolve().parent
STORE = here/'game_builds.json'
HEADER = here.parent/'src/game_builds.hpp'
PATTERNS = here.parent/'patterns.txt'
FUNCTIONS = ('add', 'clear', 'init', 'set')
SIGNATURE = 12
DEPTH = 2
# Constant in game_builds.hpp -> the UPROPERTY it is the offset of.
OFFSETS = {
    'controllerState': 'PlayerState',
    'controllerNavigation': 'Navigation',
    'playerStateMarker': 'CustomDestinationAbsoluteLocation',
}


class Exe:
    def __init__(self, path):
        import pefile
        self.path = Path(path)
        raw = self.path.read_bytes()
        self.sha256 = hashlib.sha256(raw).hexdigest()
        self.bytes = len(raw)
        pe = pefile.PE(data=raw, fast_load=True)
        assert pe.FILE_HEADER.Machine == 0x8664, f'{path}: not a Win64 exe'
        self.base = pe.OPTIONAL_HEADER.ImageBase
        self.timestamp = pe.FILE_HEADER.TimeDateStamp
        self.size = pe.OPTIONAL_HEADER.SizeOfImage
        image = bytearray(self.size)
        self.sections = {}
        for s in pe.sections:
            data = s.get_data()[:s.Misc_VirtualSize]
            image[s.VirtualAddress:s.VirtualAddress+len(data)] = data
            self.sections[s.Name.rstrip(b'\0').decode()] = (s.VirtualAddress, s.VirtualAddress+s.Misc_VirtualSize)
        self.image = bytes(image)
        table = pe.OPTIONAL_HEADER.DATA_DIRECTORY[3]
        self.ranges = {}
        for i in range(table.Size//12):
            begin, end, unwind = struct.unpack_from('<III', self.image, table.VirtualAddress+12*i)
            self.ranges[begin] = (end, unwind)
        self._patterns = {}
        self.data = (self.sections['.rdata'][0], self.sections['.data'][1])

    def row(self):
        return dict(exe_sha256=self.sha256, exe_bytes=self.bytes, pe_timestamp=self.timestamp, image_size=self.size)

    def extent(self, rva):
        """End of the function that starts at rva: its range plus the chained ones that follow."""
        assert rva in self.ranges, f'{self.path.name}: no function starts at {rva:#x}'
        end, _ = self.ranges[rva]
        while end in self.ranges:
            more, unwind = self.ranges[end]
            if not self.image[unwind] >> 3 & 4:  # UNW_FLAG_CHAININFO
                break
            end = more
        return end

    def pattern(self, rva):
        """(bytes, mask, called functions) of the function at rva; mask 0 = relocated operand."""
        if rva in self._patterns:
            return self._patterns[rva]
        import capstone
        from capstone import x86_const as x
        md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)
        md.detail = True
        end = self.extent(rva)
        code = self.image[rva:end]
        mask = bytearray(b'\xff'*len(code))
        calls = []
        at = rva
        for ins in md.disasm(code, rva):
            assert ins.address == at, f'{self.path.name}: cannot decode {at:#x}'
            at += ins.size
            o = ins.address-rva
            for op in ins.operands:
                branch = ins.group(x.X86_GRP_CALL) or ins.group(x.X86_GRP_JUMP)
                if op.type == x.X86_OP_IMM and branch and ins.encoding.imm_size == 4:
                    mask[o+ins.encoding.imm_offset:o+ins.encoding.imm_offset+4] = bytes(4)
                    if not rva <= op.imm < end:
                        calls.append((o, op.imm))
                if op.type == x.X86_OP_MEM and op.mem.base == x.X86_REG_RIP:
                    mask[o+ins.encoding.disp_offset:o+ins.encoding.disp_offset+4] = bytes(4)
        # Padding between chained ranges decodes as int3 or nop; anything else was checked above.
        assert at == end or set(code[at-rva:]) <= {0xcc, 0x90}, f'{self.path.name}: decoding stopped at {at:#x}'
        self._patterns[rva] = code, bytes(mask), calls
        return self._patterns[rva]

    def masked(self, rva):
        code, mask, _ = self.pattern(rva)
        return bytes(a & m for a, m in zip(code, mask))

    def masked_sha256(self, rva):
        return hashlib.sha256(self.masked(rva)).hexdigest()

    def find(self, wanted):
        """Every function start whose masked body equals wanted = (bytes, mask)."""
        code, mask = wanted
        best, length, i = 0, 0, 0
        while i < len(mask):
            j = i
            while j < len(mask) and mask[j]:
                j += 1
            if j-i > length:
                best, length = i, j-i
            i = j+1
        assert length >= 6, 'function too short to look for'
        run = code[best:best+length]
        begin, end = self.sections['.text']
        hits = []
        at = self.image.find(run, begin, end)
        while at != -1:
            start = at-best
            if start in self.ranges and start+len(code) <= end and \
                    all(not (self.image[start+k] ^ code[k]) & mask[k] for k in range(len(code))):
                hits.append(start)
            at = self.image.find(run, at+1, end)
        return hits

    # Reflection tables (UE 5.5 FPropertyParamsBase): name pointer at 0, array
    # size and offset as two uint16 at 48. A class lists its properties as an
    # array of pointers; FClassParams points to the array at 40 and counts at 56.
    def _pointer(self, at):
        value = struct.unpack_from('<Q', self.image, at)[0]-self.base
        return value if 0 < value < self.size-64 else 0

    def _name(self, at):
        end = self.image.find(b'\0', at, at+200)
        text = self.image[at:end]
        return text.decode() if end > at and all(32 < c < 127 for c in text) else None

    def _property(self, at):
        if not at or not self._pointer(at):
            return None
        name = self._name(self._pointer(at))
        dim, offset = struct.unpack_from('<HH', self.image, at+48)
        return (name, offset) if name and 0 < dim < 5000 else None

    def classes_with(self, name):
        """[(offset of the property, ordered property names of its class)]"""
        needle = name.encode()+b'\0'
        found = []
        at = self.image.find(b'\0'+needle, *self.data)
        while at != -1:
            for param in self._pointers_to(at+1):
                if self._property(param):
                    found += self._owners(param)
            at = self.image.find(b'\0'+needle, at+1, self.data[1])
        return found

    def _pointers_to(self, rva):
        target = struct.pack('<Q', self.base+rva)
        at = self.image.find(target, *self.data)
        while at != -1:
            if at % 8 == 0:
                yield at
            at = self.image.find(target, at+1, self.data[1])

    def _owners(self, param):
        owners = []
        for slot in self._pointers_to(param):
            first = slot
            # The class's array starts at or before this slot; take the nearest start.
            while first >= slot-8*2047:
                hit = False
                for holder in self._pointers_to(first):
                    count = struct.unpack_from('<I', self.image, holder-40+56)[0] >> 15 & 2047
                    props = [self._property(self._pointer(first+8*k)) for k in range(count)]
                    if first+8*count > slot and all(props):
                        owners.append((dict(props)[self._property(param)[0]], [p[0] for p in props]))
                        hit = True
                if hit or not self._property(self._pointer(first-8)):
                    break
                first -= 8
        return owners


def fingerprint(names):
    return hashlib.sha256('\n'.join(names).encode()).hexdigest()[:16]


def load():
    return json.loads(STORE.read_text())


def save(store):
    store['builds'].sort(key=lambda b: int(b['steam_build']))
    STORE.write_text(json.dumps(store, indent=1)+'\n')
    HEADER.write_text(render(store))


def render(store):
    builds = store['builds']
    names = ', '.join(b['steam_build'] for b in builds)
    lines = [
        '// Written by mod/tools/game_profile.py from mod/tools/game_builds.json. Do not edit.',
        f'// Game builds (Steam): {names}. Inputs: MotorTown-Win64-Shipping.exe of each build,',
        '// named by SHA-256 below. After a game update: the head of that script.',
        '// Included by game_profile.hpp, after the types it uses.',
        '#pragma once',
        '',
        'namespace mt {',
        '// The tested builds, by PE timestamp and image size.',
        'constexpr Profile profiles[] = {',
    ]
    for b in builds:
        lines.append(f"    // exe SHA-256 {b['exe_sha256']}")
        lines.append(f"    {{{b['pe_timestamp']:#010x}, {b['image_size']:#010x}, \"{b['steam_build']}\"}},")
    lines.append('};')
    lines.append('// Offsets of UPROPERTY fields, read from the reflection tables of the exe.')
    lines.append('namespace reflected {')
    for constant, prop in OFFSETS.items():
        values = {b['offsets'][constant]['value'] for b in builds}
        assert len(values) == 1, f'{prop} is not at one offset in all builds: the fallback in the mod needs per-build offsets'
        lines.append(f'constexpr size_t {constant}={values.pop():#x}; // {prop}')
    lines += ['}', '} // namespace mt', '']
    return '\n'.join(lines)


def pattern_text(exe, rva):
    code, mask, _ = exe.pattern(rva)
    return ''.join(f'{c:02x}' if m else '??' for c, m in zip(code, mask))


def read_patterns(text=None):
    """[(function, steam build, masked bytes with 0 for any, mask)] of patterns.txt"""
    lines = [l for l in (PATTERNS.read_text() if text is None else text).splitlines() if l and not l.startswith('#')]
    assert lines and lines[0] == 'mtnav-patterns 1', 'patterns.txt: wrong first line'
    out = []
    for line in lines[1:]:
        function, build, length, body = line.split(' ')
        assert function in FUNCTIONS and len(body) == 2*int(length), f'patterns.txt: bad line for {function}'
        pairs = [body[i:i+2] for i in range(0, len(body), 2)]
        out.append((function, build, bytes(0 if p == '??' else int(p, 16) for p in pairs),
                    bytes(0 if p == '??' else 255 for p in pairs)))
    return out


def check_patterns(store):
    """Without an exe: every line is the body of a stored build, and every function has one."""
    have = set()
    for function, build, code, _ in read_patterns():
        stored = next(b for b in store['builds'] if b['steam_build'] == build)['functions'][function]
        assert hashlib.sha256(code).hexdigest() == stored['masked_sha256'], \
            f'patterns.txt: {function} of {build} is not the stored body; run patterns'
        have.add(function)
    assert have == set(FUNCTIONS), 'patterns.txt: a function has no pattern'


def write_patterns(store, paths):
    lines, seen, used = [], set(), []
    for path in paths:
        exe = Exe(path)
        build = next((b for b in store['builds'] if b['exe_sha256'] == exe.sha256), None)
        assert build, f'{path}: not the exe of a stored build; add it first'
        verify(exe, build)
        used.append(f"{build['steam_build']} (SHA-256 {exe.sha256})")
        for f in FUNCTIONS:
            text = pattern_text(exe, build['functions'][f]['rva'])
            if (f, text) not in seen:
                seen.add((f, text))
                lines.append(f"{f} {build['steam_build']} {len(text)//2} {text}")
    head = ['# Written by mod/tools/game_profile.py patterns. Do not edit.',
            '# Inputs: MotorTown-Win64-Shipping.exe of Steam build '+', '.join(used)+'.',
            '# Each line: function, the build its body was taken from, bytes, the body; ?? = any byte.',
            'mtnav-patterns 1']
    order = {f: i for i, f in enumerate(FUNCTIONS)}
    PATTERNS.write_text('\n'.join(head+sorted(lines, key=lambda l: order[l.split(' ')[0]]))+'\n')
    check_patterns(store)


def scan(exe, patterns):
    """The mod's rule: per function the first pattern that has a place; exactly one place."""
    found = {}
    for function, build, code, mask in patterns:
        if function in found:
            continue
        hits = exe.find((code, mask))
        assert len(hits) < 2, f'pattern-ambiguous-{function}: {len(hits)} places for the body of {build}'
        if hits:
            found[function] = hits[0]
    for function in FUNCTIONS:
        assert function in found, f'pattern-miss-{function}: no body in patterns.txt is in {exe.path.name}'
    return found


def describe(exe, rvas, offsets, note):
    functions = {}
    for f in FUNCTIONS:
        rva = rvas[f]
        functions[f] = dict(rva=rva, signature=exe.image[rva:rva+SIGNATURE].hex(),
                            bytes=exe.extent(rva)-rva, masked_sha256=exe.masked_sha256(rva))
    return dict(exe.row(), functions=functions, offsets=offsets, source=note)


def verify(exe, build):
    """The exe is the one the stored row describes."""
    name = build['steam_build']
    for key, value in exe.row().items():
        stored = build.get(key)
        assert stored in (None, value), f'{exe.path.name} is not build {name}: {key} is {value}, stored {stored}'
    for f in FUNCTIONS:
        function = build['functions'][f]
        rva = function['rva']
        assert exe.image[rva:rva+SIGNATURE].hex() == function['signature'], f'{name}: signature of {f} differs'
        assert rva in exe.ranges, f'{name}: {f} is not a function start'
        if 'masked_sha256' in function:
            assert exe.masked_sha256(rva) == function['masked_sha256'], f'{name}: body of {f} differs'


def same_callees(ref, ref_rva, new, new_rva, depth, seen):
    """Counts the called functions that are equal too; stops at the first that is not."""
    if depth == 0 or (ref_rva, new_rva) in seen:
        return 0
    seen.add((ref_rva, new_rva))
    ref_calls, new_calls = ref.pattern(ref_rva)[2], new.pattern(new_rva)[2]
    assert [o for o, _ in ref_calls] == [o for o, _ in new_calls]
    count = 0
    for (_, a), (_, b) in zip(ref_calls, new_calls):
        if a not in ref.ranges or b not in new.ranges:
            assert a not in ref.ranges and b not in new.ranges, f'call targets {a:#x} / {b:#x} differ in kind'
            continue  # a jump into the middle of a function or a thunk without unwind data
        assert ref.masked(a) == new.masked(b), \
            f'function called from {ref_rva:#x} changed: {a:#x} in the reference, {b:#x} in the new exe'
        count += 1+same_callees(ref, a, new, b, depth-1, seen)
    return count


def reflected(exe, known=None, ref=None):
    """Offsets of the OFFSETS properties. known: stored values to pick the class by; ref: exe to compare with."""
    result = {}
    for constant, prop in OFFSETS.items():
        classes = {fingerprint(names): (offset, names) for offset, names in exe.classes_with(prop)}
        if ref is not None:
            wanted = ref[constant]
            assert wanted['class'] in classes, \
                f'{prop}: the class with {wanted["properties"]} properties changed; compare it by hand'
            offset, names = classes[wanted['class']]
        else:
            picked = [(o, n) for o, n in classes.values() if o == known[constant]]
            assert len(picked) == 1, f'{prop}: {len(picked)} classes have it at {known[constant]:#x}'
            offset, names = picked[0]
        result[constant] = dict(property=prop, value=offset, properties=len(names), **{'class': fingerprint(names)})
    return result


def add(store, steam_build, path, ref_path):
    exe = Exe(path)
    builds = {b['steam_build']: b for b in store['builds']}
    if steam_build in builds:
        build = builds[steam_build]
        verify(exe, build)
        known = {c: o['value'] for c, o in build['offsets'].items()}
        rvas = {f: build['functions'][f]['rva'] for f in FUNCTIONS}
        builds[steam_build] = dict(steam_build=steam_build, **describe(
            exe, rvas, reflected(exe, known=known), build['source']))
        print(f'{steam_build}: the exe equals the stored row; row completed')
    else:
        assert ref_path, 'a new build needs --ref: the exe of a stored build'
        ref = Exe(ref_path)
        base = next((b for b in store['builds'] if b.get('exe_sha256') == ref.sha256), None)
        assert base, f'{ref_path} is not the exe of a stored build'
        verify(ref, base)
        rvas = {}
        for f in FUNCTIONS:
            old = base['functions'][f]['rva']
            code, mask, _ = ref.pattern(old)
            hits = exe.find((code, mask))
            assert len(hits) == 1, f'{f}: {len(hits)} functions in the new exe equal the old body ({len(code)} bytes)'
            rvas[f] = hits[0]
            callees = same_callees(ref, old, exe, hits[0], DEPTH, set())
            print(f'{f}: {old:#x} -> {hits[0]:#x} ({hits[0]-old:+#x}), {len(code)} bytes equal, '
                  f'{callees} called functions equal')
        offsets = reflected(exe, ref=base['offsets'])
        for constant, o in offsets.items():
            print(f"{constant} ({o['property']}): {o['value']:#x}, was {base['offsets'][constant]['value']:#x}")
        note = f"found by game_profile.py from build {base['steam_build']}"
        builds[steam_build] = dict(steam_build=steam_build, **describe(exe, rvas, offsets, note))
    store['builds'] = list(builds.values())
    save(store)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', required=True)
    a = sub.add_parser('add')
    a.add_argument('steam_build')
    a.add_argument('exe')
    a.add_argument('--ref')
    for name in ('scan', 'patterns'):
        sub.add_parser(name).add_argument('exe', nargs='+')
    c = sub.add_parser('check')
    c.add_argument('exe', nargs='+')
    r = sub.add_parser('render')
    r.add_argument('--check', action='store_true')
    args = parser.parse_args()
    store = load()
    if args.command == 'add':
        assert args.steam_build.isdigit()
        add(store, args.steam_build, args.exe, args.ref)
    elif args.command == 'check':
        for path in args.exe:
            exe = Exe(path)
            build = next((b for b in store['builds'] if b.get('exe_sha256') == exe.sha256), None)
            assert build, f'{path}: no stored build has SHA-256 {exe.sha256}'
            verify(exe, build)
            assert reflected(exe, ref=build['offsets']) == build['offsets']
            found = scan(exe, read_patterns())
            assert found == {f: build['functions'][f]['rva'] for f in FUNCTIONS}, f'{path}: patterns.txt finds {found}'
            print(f"{path}: build {build['steam_build']} OK")
    elif args.command == 'scan':
        for path in args.exe:
            exe = Exe(path)
            found = scan(exe, read_patterns())
            build = next((b['steam_build'] for b in store['builds'] if b['exe_sha256'] == exe.sha256), 'not stored')
            print(f"{path}: build {build}, "+', '.join(f'{f} {found[f]:#x}' for f in FUNCTIONS))
    elif args.command == 'patterns':
        write_patterns(store, args.exe)
    elif args.check:
        check_patterns(store)
        assert HEADER.read_text() == render(store), f'{HEADER} is not what the store renders; run render'
        print('game_builds.hpp and patterns.txt match game_builds.json')
    else:
        HEADER.write_text(render(store))


if __name__ == '__main__':
    try:
        main()
    except AssertionError as error:
        sys.exit(f'game_profile.py: {error}')
