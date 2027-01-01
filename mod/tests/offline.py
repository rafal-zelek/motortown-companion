# /// script
# requires-python = ">=3.11"
# dependencies = ["pefile", "lupa"]
# ///
"""Run with uv run tests/offline.py from mod/ after build.sh. No game required."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json, os, re, struct, subprocess, sys, tomllib
import pefile
from lupa.lua54 import LuaRuntime

here = Path(__file__).resolve().parents[1]
scripts = here
pe = pefile.PE(str(here.parent/'dist/MTNav.dll'))
assert pe.FILE_HEADER.Machine == 0x8664
assert {s.name for s in pe.DIRECTORY_ENTRY_EXPORT.symbols} == {b'mt_snapshot', b'mt_place', b'mt_build'}
print('x64 exports OK')
release = tomllib.loads((here.parent/'creator-release.toml').read_text())
mods = {m['id']: m for m in release['mods']}
assert {p.name for p in (here.parent/'dist/mods').iterdir()} == set(mods)
recipe = mods['rafal.gps-integration']
stage = here.parent/'dist/mods'/recipe['id']
for server in (m for m in release['mods'] if m['target'] == 'dedicated'):
    # dedicated/tests/verify.py checks the files of these mods.
    assert (here.parent/'dist/mods'/server['id']/server['entrypoints']['lua']).is_file()
assert {p.relative_to(stage).as_posix() for p in stage.rglob('*') if p.is_file()} == set(recipe['entrypoints'].values())
assert (stage/recipe['entrypoints']['lua']).read_bytes() == (here/'main.lua').read_bytes()
assert (stage/recipe['entrypoints']['native']).read_bytes() == (here.parent/'dist/MTNav.dll').read_bytes()
print('Staged Federation payloads match the recipe')
# The build table is generated: the header is what the store renders, and the
# recipe names exactly the stored exes.
builds = json.loads((here/'tools/game_builds.json').read_text())['builds']
subprocess.run([sys.executable,str(here/'tools/game_profile.py'),'render','--check'],check=True)
assert sorted(b['exe_sha256'] for b in builds) == sorted(recipe['compatibility']['client_exes'])
assert [b['steam_build'] for b in builds] == ['27589408','27623177','27713750']
dll = (here.parent/'dist/MTNav.dll').read_bytes()
for b in builds:
    # Each row is in the library: timestamp and image size, then the Steam build.
    assert struct.pack('<II',b['pe_timestamp'],b['image_size']) in dll and b['steam_build'].encode()+b'\0' in dll
    for f in b['functions'].values():
        assert struct.pack('<Q',f['rva'])+bytes.fromhex(f['signature']) in dll
print('Build table matches the store, the recipe and MTNav.dll')
catalog = json.loads((here.parent/'mtmod-catalog.json').read_text(encoding='utf-8'))
entry, = catalog['mods']
assert entry['id'] == recipe['id'] and entry['target'] == recipe['target'] and entry['name'] == recipe['name']
assert entry['release']['version'] == release['version'] and entry['release']['asset'] == 'mtmod-federation.zip'
assert re.fullmatch(r'v0\.\d+\.\d+', entry['release']['tag']), 'mod releases are tagged v0.Y.Z'
for text in (entry, entry['translations']['pl']):
    assert len(text['summary']) <= 140 and len(text['description']) <= 8000
    assert len(text['changes']) <= 10 and all(len(line) <= 120 for line in text['changes'])
assert len(entry['translations']['pl']['captions']) == len(entry['screenshots'])
for shot in entry['screenshots']:
    assert (here.parent/shot['file']).stat().st_size <= 2_000_000 and len(shot['caption']) <= 120
print('Catalog entry matches the recipe')
with TemporaryDirectory() as temp:
    exe = Path(temp)/'sample'
    subprocess.run([os.environ.get('CXX','c++'),'-std=c++17',str(here/'tests/snapshot.cpp'),'-o',str(exe)],check=True)
    data = json.loads(subprocess.check_output([exe]))
    r, = data['routes']
    assert data['manual_cm'] == r['destination_cm'] == [600,800,-100]
    assert data['nav_candidates'] == [dict(slot=79,xyz=data['manual_cm'],enabled=True)]
    assert r['native_m']==10 and r['node_ids']==[-1,42,-1] and r['points_cm'][1]==[300,400,-100]
    print('Route ABI and length checks OK')
    game = Path(temp)/'Steam Library/Motor Town'
    folder = game/'mtmod/data'/recipe['id']
    folder.mkdir(parents=True)
    library = game/'mtmod/mods'/recipe['id']/recipe['entrypoints']['native']
    lua=LuaRuntime()
    lua.globals().folder=folder.as_posix()+'/'
    lua.globals().library=library.as_posix()
    lua.execute("""
        mtmod_context={data_root=folder:sub(1,-2),native_path=library}
        local yes=function() return true end
        local gs={IsValid=yes,PlayerArray={1},Navigation={IsValid=yes,GetAddress=function()return 20 end,GraphData={Nodes={}}}}
        for i=1,401 do
          gs.Navigation.GraphData.Nodes[i]={NodeIndex=i-1,Lane=1,CrossroadId=-1,SpeedLimit=1666.666,Flags=1,
            AbsoluteLocation={X=i,Y=i*2,Z=-4},Edges={{NodeIndex=i%401,Cost=2,Distance=9,Flags=8}}}
        end
        local world={IsValid=yes,GameState=gs}
        pc={IsValid=yes,HasAuthority=yes,GetWorld=function() return world end,IsLocalController=yes,GetAddress=function() return 10 end,
            PlayerState={IsValid=yes,CustomDestinationAbsoluteLocation={X=0,Y=0,Z=0}},Pawn={IsValid=yes},
            Navigation={IsValid=yes,GetAddress=function()return 30 end,
                GetFullName=function()return "MTPlayerNavigation /Game/Maps/Jeju/Test" end}}
        focus=false
        attempts=0
        local sys={IsValid=yes}
        function sys:GetConsoleVariableBoolValue(name)
            assert(name=="Slate.RequireFocusForGamepadInput")
            return focus
        end
        function sys:ExecuteConsoleCommand(ctx,cmd,player)
            assert(ctx==pc and player==pc and (cmd=="Slate.RequireFocusForGamepadInput 1" or cmd=="Slate.RequireFocusForGamepadInput 0"))
            attempts=attempts+1
            if not reject then focus=cmd:sub(-1)=="1" end
        end
        function require() error("the host isolates modules: nothing outside the mod can be required") end
        function FindAllOf(name)
            assert(name=="PlayerController")
            -- A listen server also holds the other players' controllers.
            return {{IsValid=yes,IsLocalController=function() return false end},pc}
        end
        function StaticFindObject(path)
            assert(path=="/Script/Engine.Default__KismetSystemLibrary")
            return sys
        end
        calls=0
        build='27623177'
        snapshot='ready'
        function package.loadlib(path, name)
            assert(path==library)
            if name=="mt_build" then return function()
                local f=assert(io.open(folder.."native.result","w"))
                f:write("build "..build)
                f:close()
            end end
            return function()
                local f=assert(io.open(folder.."native.args","r"))
                local id,nav,controller,x,y,z=f:read("*a"):match("(%S+) (%d+) (%d+) (%-?%d+) (%-?%d+) (%-?%d+)")
                f:close()
                assert(nav=="30" and controller=="10")
                local msg=snapshot
                if name=="mt_place" then
                    calls=calls+1
                    pc.PlayerState.CustomDestinationAbsoluteLocation={X=tonumber(x),Y=tonumber(y),Z=tonumber(z)}
                    msg="accepted"
                end
                f=assert(io.open(folder.."native.result","w"))
                f:write(id.." "..msg)
                f:close()
            end
        end
        function LoopInGameThreadWithDelay(ms,f) tick=f end
        os.time=function()return 10 end
        function join() gs.PlayerArray[2]=2; pc.HasAuthority=function() return false end end
    """)
    lua.execute((scripts/'main.lua').read_text())
    status=lambda: json.loads((folder/'status.json').read_text())
    lua.execute('tick();tick()')
    ready = dict(protocol=1, modVersion=release['version'], gameBuild='27623177', state='ready', reason='')
    assert status()==ready, status()
    graph=json.loads((folder/'graph.json').read_text())
    assert len(graph['nodes'])==graph['count']==401
    assert graph['nodes'][400]['edges']==[[0,2,9,8]]
    def send(suffix, stamp=10):
        ident='ce01'+suffix*28
        (folder/'waypoint.in').write_text(f'{ident} {stamp} 1200 1700 -300')
        lua.execute('tick()')
        return (folder/'waypoint.ack').read_text()
    assert send('a',1).endswith(' failed')
    assert send('b').endswith(' called')
    lua.execute('tick();tick();tick();tick()')
    assert (folder/'waypoint.ack').read_text().endswith(' confirmed')
    send('b')
    lua.execute('join();tick()')
    assert status()==ready
    assert send('c').endswith(' called')
    lua.execute('tick();tick();tick();tick()')
    assert (folder/'waypoint.ack').read_text().endswith(' confirmed')
    lua.execute('pc.IsLocalController=function() return false end; tick()')
    assert status()==ready|dict(state='notReady', reason='no-session')
    send('d')
    assert lua.globals().calls==2
    lua.execute('pc.IsLocalController=function()return true end')
    lua.execute("os.time=function()return 11 end; snapshot='bad-nav'; tick()")
    assert status()==ready|dict(state='notReady', reason='bad-nav')
    lua.execute("os.time=function()return 12 end; snapshot='ready'; tick()")
    assert status()==ready
    print('status.json contract OK')
    print('Lua 5.4 chunked graph, stale command, duplicate and offline gates OK')
    def focus_tick(now, active=True):
        if active:
            (folder/'pad.focus').write_text(str(now))
        lua.execute(f'os.time=function()return {now} end; tick()')
        return (folder/'gamepad.live').read_text().split()[0]
    assert lua.globals().attempts==0
    lua.execute('reject=true')
    assert focus_tick(14)=='unconfirmed'
    lua.execute('reject=false')
    assert focus_tick(15)=='enabled'
    assert focus_tick(17,False)=='idle' and not lua.globals().focus
    lua.execute('focus=true')
    assert focus_tick(18)=='enabled'
    (folder/'pad.focus').unlink()
    assert focus_tick(19,False)=='idle' and lua.globals().focus
    assert lua.globals().calls==2
    lua.execute("build=''")
    lua.execute((scripts/'main.lua').read_text())
    lua.execute('tick()')
    assert status()==ready|dict(gameBuild='', state='notReady', reason='wrong-build')
    go = (here.parent/'cmd/companion/gpsmod.go').read_text()
    assert int(re.search(r'minGPSProtocol = (\d+)', go)[1]) <= ready['protocol']
    print('Gamepad lease, retry, crash recovery, original value and offline gates OK')
