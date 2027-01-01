#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>
#include "data_path.hpp"
#include "navigation.hpp"
#include "scan.hpp"

namespace {
using namespace mt;
static bool readable(const void* ptr,size_t len) {
    MEMORY_BASIC_INFORMATION region{};
    if (!ptr || !VirtualQuery(ptr,&region,sizeof region) ||
        region.State!=MEM_COMMIT || region.Protect&(PAGE_NOACCESS|PAGE_GUARD)) return false;
    size_t off=uintptr_t(ptr)-uintptr_t(region.BaseAddress);
    return off<=region.RegionSize && len<=region.RegionSize-off;
}
// Resolve the data folder from this library. Never rely on Steam's CWD.
struct File {
    wchar_t path[2048]{};
    explicit File(const wchar_t* name) {
        HMODULE self=nullptr;
        if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS |
                GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,(LPCWSTR)&readable,&self)) return;
        DWORD n=GetModuleFileNameW(self,path,2048);
        if (!n || n>=2048 || !dataPath(path,2048,name)) path[0]=0;
    }
    // A file of the package, next to this library.
    File(const wchar_t* name,bool) {
        HMODULE self=nullptr;
        if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS |
                GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,(LPCWSTR)&readable,&self)) return;
        DWORD n=GetModuleFileNameW(self,path,2048);
        wchar_t* at=n && n<2048?path+n:path;
        while (at>path && at[-1]!=L'\\' && at[-1]!=L'/') --at;
        if (at==path || size_t(at-path)+wcslen(name)+1>2048) path[0]=0;
        else wcscpy(at,name);
    }
    FILE* open(const wchar_t* mode) const {return path[0]?_wfopen(path,mode):nullptr;}
};
static const char* snapshot(const View& view) {
    File tmp(L"route.tmp"),dst(L"route.json");
    FILE* f=tmp.open(L"wb");
    if (!f) return "write-error";
    setvbuf(f,nullptr,_IOFBF,65536);
    bool ok=serialize(f,view,readable);
    if (fclose(f)!=0 || !ok || !MoveFileExW(tmp.path,dst.path,MOVEFILE_REPLACE_EXISTING))
        return "write-error";
    return "ready";
}
// Where the game's functions are, found once in the life of the process.
struct Game {
    Byte* base=nullptr;
    const char* problem="not-scanned";
    uintptr_t rva[functionCount]{};
    char label[24]{};
};
static const Game& game() {
    static Game g;
    if (g.base) return g;
    g.base=(Byte*)GetModuleHandleW(nullptr);
    auto nt=(IMAGE_NT_HEADERS64*)(g.base+((IMAGE_DOS_HEADER*)g.base)->e_lfanew);
    buildLabel(nt->FileHeader.TimeDateStamp,nt->OptionalHeader.SizeOfImage,g.label);
    g.problem="patterns-missing";
    FILE* f=File(L"patterns.txt",true).open(L"rb");
    if (!f) return g;
    static char text[maxPatternFile+1];
    size_t size=fread(text,1,sizeof text,f);
    fclose(f);
    static Patterns patterns;
    g.problem=parsePatterns(text,size,patterns);
    if (!g.problem) g.problem=locate(g.base,nt->OptionalHeader.SizeOfImage,patterns,g.rva);
    return g;
}
static const char* setTarget(const Game& g,const Layout& layout,Byte* nav,Byte* pc,View& view,Position p) {
    if (!inWorld(p) || view.manualCount>maxReplace) return "bounds";
    Args a{};
    memcpy(a.to,&p,sizeof p);
    a.route=1;
    a.adjust=1;
    using Init=void*(*)(void*);
    using Clear=void(*)(void*,Byte);
    using Add=void(*)(void*,Args*);
    using Set=void(*)(void*,Byte,Args*);
    using Release=void(*)(void*);
    auto matches=[&] {
        if (inspect(nav,pc,readable,view,layout)) return false;
        auto slot=view.records+firstManual*stride;
        return slot[destination::enabled] && !memcmp(slot+destination::position,a.to,sizeof p);
    };
    ((Init)(g.base+g.rva[initIndex]))(&a.text);
    int prior=view.manualCount;
    if (!prior) ((Add)(g.base+g.rva[addIndex]))(nav,&a);
    else {
        ((Set)(g.base+g.rva[setIndex]))(nav,firstManual,&a);
        for (int i=firstManual+prior-1;i>firstManual && matches();--i)
            ((Clear)(g.base+g.rva[clearIndex]))(nav,(Byte)i);
    }
    if (a.text) (*(Release**)a.text)[textReleaseIndex](a.text);
    return matches() && view.manualCount==1?"accepted":"unconfirmed";
}
// Synchronous handoff from UE4SS's own Lua game-thread callback. The companion
// server never submits object addresses and must never serve the data folder.
static int invoke(bool apply) {
    File args(L"native.args"),result(L"native.result");
    FILE* f=args.open(L"rb");
    if (!f) return 0;
    char id[33]{};
    unsigned long long navAddress=0,controllerAddress=0;
    int x=0,y=0,z=0;
    unsigned long long offsets[3]{};
    // The three offsets are optional: main.lua sends 0 for one it could not read.
    int n=fscanf(f,"%32s %llu %llu %d %d %d %llu %llu %llu",id,&navAddress,&controllerAddress,&x,&y,&z,
                 &offsets[0],&offsets[1],&offsets[2]);
    fclose(f);
    DeleteFileW(args.path);
    if (n!=6 && n!=9) return 0;
    if (apply && (strlen(id)!=32 || strncmp(id,"ce01",4) ||
            strspn(id,"0123456789abcdef")!=32)) return 0;
    if (!apply && strcmp(id,"snapshot")) return 0;
    auto nav=(Byte*)navAddress;
    auto pc=(Byte*)controllerAddress;
    View view{};
    Layout layout;
    const Game& g=game();
    const char* status=g.problem;
    if (!status && !layout.set(offsets[0],offsets[1],offsets[2])) status="bad-offsets";
    if (!status) status=inspect(nav,pc,readable,view,layout);
    if (!status) status=apply?setTarget(g,layout,nav,pc,view,{double(x),double(y),double(z)}):snapshot(view);
    f=result.open(L"wb");
    if (f) { fprintf(f,"%s %s",id,status); fclose(f); }
    return 0;
}
} // namespace
extern "C" __declspec(dllexport) int mt_snapshot(void*) {return invoke(false);}
extern "C" __declspec(dllexport) int mt_place(void*) {return invoke(true);}
// Names the game and says whether its functions were found: "build <Steam build
// or unknown-<PE timestamp>> <ok or the reason>". The first call scans the exe.
extern "C" __declspec(dllexport) int mt_build(void*) {
    const Game& g=game();
    FILE* f=File(L"native.result").open(L"wb");
    if (f) { fprintf(f,"build %s %s",g.label,g.problem?g.problem:"ok"); fclose(f); }
    return 0;
}
