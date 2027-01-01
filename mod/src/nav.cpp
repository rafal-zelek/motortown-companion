#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>
#include "data_path.hpp"
#include "navigation.hpp"

namespace {
using namespace mt;
static bool readable(const void* ptr,size_t len) {
    MEMORY_BASIC_INFORMATION region{};
    if (!ptr || !VirtualQuery(ptr,&region,sizeof region) ||
        region.State!=MEM_COMMIT || region.Protect&(PAGE_NOACCESS|PAGE_GUARD)) return false;
    size_t off=uintptr_t(ptr)-uintptr_t(region.BaseAddress);
    return off<=region.RegionSize && len<=region.RegionSize-off;
}
static const Profile* buildMatches(Byte* b) {
    if (!b) return nullptr;
    auto nt=(IMAGE_NT_HEADERS64*)(b+((IMAGE_DOS_HEADER*)b)->e_lfanew);
    return matchesBuild(b,nt->FileHeader.TimeDateStamp,nt->OptionalHeader.SizeOfImage,readable);
}
// Resolve the data folder from this library. Never rely on Steam's CWD.
struct File {
    wchar_t path[2048]{};
    explicit File(const wchar_t* name) {
        HMODULE self=nullptr;
        if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS |
                GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,(LPCWSTR)&buildMatches,&self)) return;
        DWORD n=GetModuleFileNameW(self,path,2048);
        if (!n || n>=2048 || !dataPath(path,2048,name)) path[0]=0;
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
static const char* setTarget(const Profile& profile,Byte* b,Byte* nav,Byte* pc,View& view,Position p) {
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
        if (inspect(nav,pc,readable,view)) return false;
        auto slot=view.records+firstManual*stride;
        return slot[destination::enabled] && !memcmp(slot+destination::position,a.to,sizeof p);
    };
    ((Init)(b+profile.init.rva))(&a.text);
    int prior=view.manualCount;
    if (!prior) ((Add)(b+profile.add.rva))(nav,&a);
    else {
        ((Set)(b+profile.set.rva))(nav,firstManual,&a);
        for (int i=firstManual+prior-1;i>firstManual && matches();--i)
            ((Clear)(b+profile.clear.rva))(nav,(Byte)i);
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
    int n=fscanf(f,"%32s %llu %llu %d %d %d",id,&navAddress,&controllerAddress,&x,&y,&z);
    fclose(f);
    DeleteFileW(args.path);
    if (n!=6) return 0;
    if (apply && (strlen(id)!=32 || strncmp(id,"ce01",4) ||
            strspn(id,"0123456789abcdef")!=32)) return 0;
    if (!apply && strcmp(id,"snapshot")) return 0;
    auto b=(Byte*)GetModuleHandleW(nullptr);
    auto nav=(Byte*)navAddress;
    auto pc=(Byte*)controllerAddress;
    View view{};
    const auto* profile=buildMatches(b);
    const char* status=profile?inspect(nav,pc,readable,view):"wrong-build";
    if (!status) status=apply?setTarget(*profile,b,nav,pc,view,{double(x),double(y),double(z)}):snapshot(view);
    f=result.open(L"wb");
    if (f) { fprintf(f,"%s %s",id,status); fclose(f); }
    return 0;
}
} // namespace
extern "C" __declspec(dllexport) int mt_snapshot(void*) {return invoke(false);}
extern "C" __declspec(dllexport) int mt_place(void*) {return invoke(true);}
// Names the Steam build of the running game, or nothing for an unknown one.
extern "C" __declspec(dllexport) int mt_build(void*) {
    const auto* profile=buildMatches((Byte*)GetModuleHandleW(nullptr));
    FILE* f=File(L"native.result").open(L"wb");
    if (f) { fprintf(f,"build %s",profile?profile->steamBuild:""); fclose(f); }
    return 0;
}
