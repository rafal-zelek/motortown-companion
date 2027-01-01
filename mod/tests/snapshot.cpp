#include "../src/data_path.hpp"
#include "../src/navigation.hpp"
#include <assert.h>
#include <initializer_list>

using namespace mt;
template<class T> void put(Byte *b,int offset,T value) {
    memcpy(b+offset,&value,sizeof value);
}
static void checkDataPath() {
    // Both separators: Lua hands the loader a path with forward slashes.
    for (const wchar_t* library : {
            L"D:\\Steam Library\\Motor Town\\mtmod\\mods\\rafal.gps-integration\\native\\MTNav.dll",
            L"D:\\Steam Library\\Motor Town/mtmod/mods/rafal.gps-integration/native/MTNav.dll"}) {
        wchar_t path[256];
        wcscpy(path,library);
        assert(dataPath(path,256,L"route.json"));
        assert(wcsstr(path,L"mtmod") && wcsstr(path,L"data\\rafal.gps-integration\\route.json"));
        assert(!wcsstr(path,L"mods") && !wcsncmp(path,L"D:\\Steam Library\\Motor Town",27));
    }
    wchar_t other[256]=L"C:\\ue4ss\\Mods\\MTGPS\\Scripts\\MTNav.dll";
    assert(!dataPath(other,256,L"route.json"));
    wchar_t shortPath[256]=L"mods\\x\\MTNav.dll";
    assert(!dataPath(shortPath,256,L"route.json"));
    wchar_t tight[48]=L"C:\\g\\mtmod\\mods\\a.b\\native\\MTNav.dll";
    assert(!dataPath(tight,48,L"a-name-that-does-not-fit-here.json"));
}
int main() {
    checkDataPath();
    // Independent fixture for the supported executable. Reject any changed signature.
    uint32_t largest=0;
    for (const auto& profile:profiles) largest=profile.size>largest?profile.size:largest;
    static Byte image[0x0c000000]{};
    assert(largest<=sizeof image && sizeof profiles/sizeof *profiles==3);
    auto valid=[](const void*,size_t){return true;};
    for (const auto& profile:profiles) {
        memset(image,0,largest);
        for (auto f:functions) memcpy(image+(profile.*f).rva,(profile.*f).signature,sizeof(Function::signature)-1);
        for (const auto& other:profiles)
            assert(matchesBuild(image,other.timestamp,other.size,valid)==(&other==&profile?&profile:nullptr));
        assert(!matchesBuild(image,profile.timestamp+1,profile.size,valid));
        assert(!matchesBuild(image,profile.timestamp,profile.size-1,valid));
        for (auto f:functions) {
            image[(profile.*f).rva]^=1;
            assert(!matchesBuild(image,profile.timestamp,profile.size,valid));
            image[(profile.*f).rva]^=1;
        }
    }
    assert(!strcmp(profiles[2].steamBuild,"27713750"));
    Byte pc[0x1118]{},nav[120]{},state[1032]{},slots[slotCount*stride]{},points[pointStride*3]{};
    auto readable=[](const void* p,size_t bytes){return p && bytes>0;};
    View view{};
    assert(inspect(nav,pc,readable,view));
    put(pc,0x1110,nav);put(nav,88,pc);put(pc,696,state);
    put(nav,96,slots);put(nav,104,90);put(nav,108,90);
    put(state,1008,Position{600,800,-100});
    Byte* first=slots+79*stride;
    first[stride+4]=1;
    assert(inspect(nav,pc,readable,view));
    first[stride+4]=0;first[4]=1;
    assert(!inspect(nav,pc,readable,view) && view.manualCount==1);
    put(first,32,view.marker);put(first,88,points);
    put(first,96,3);put(first,100,3);put(first,104,1000.f);
    put(points,16,Position{0,0,-100});put(points,88,-1);
    put(points,pointStride+16,Position{300,400,-100});put(points,pointStride+88,42);
    put(points,2*pointStride+16,Position{600,800,-100});put(points,2*pointStride+88,-1);
    Route r{};
    assert(route(first,readable,r));
    put(first,100,1);
    assert(!route(first,readable,r));
    put(first,100,3);put(first,104,200.f);
    assert(!route(first,readable,r));
    put(first,104,1000.f);
    assert(serialize(stdout,view,readable));
}
