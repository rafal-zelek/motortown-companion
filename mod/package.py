from hashlib import sha256
from pathlib import Path
from urllib.request import urlretrieve
from zipfile import ZipFile, ZIP_DEFLATED

loader = Path("dist/UE4SS_v4.0.0.zip")
if not loader.exists():
    urlretrieve("https://github.com/UE4SS-RE/RE-UE4SS/releases/download/v4.0.0/" + loader.name, loader)
if sha256(loader.read_bytes()).hexdigest() != "251ad0d1381a241750e036f5918cbf2b5d7ec58ebc608cb2dd09d459d0c81e45":
    raise SystemExit("Incorrect UE4SS checksum")
with ZipFile(loader) as src, ZipFile("dist/phone-mod.zip", "w", ZIP_DEFLATED) as out:
    for name in ("dwmapi.dll", "ue4ss/UE4SS.dll", "ue4ss/LICENSE",
                 "ue4ss/Mods/shared/UEHelpers/UEHelpers.lua"):
        out.writestr(name,src.read(name))
    ini="ue4ss/UE4SS-settings.ini"
    out.writestr(ini,src.read(ini).replace(b"EnableDumping = 1", b"EnableDumping = 0"))
    out.writestr("ue4ss/Mods/mods.txt", b"MTGPS : 1\r\n")
    out.writestr("ue4ss/Mods/MTGPS/Scripts/main.lua",Path("mod/main.lua").read_bytes())
    out.writestr("ue4ss/Mods/MTGPS/Scripts/MTNav.dll",Path("dist/MTNav.dll").read_bytes())
