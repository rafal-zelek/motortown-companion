#include "../src/navigation.hpp"
#include <assert.h>

using namespace mt;
template<class T> void put(Byte *b,int offset,T value) {
    memcpy(b+offset,&value,sizeof value);
}
int main() {
    // Independent fixture for the supported executable. Reject any changed signature.
    static Byte image[profiles[1].size]{};
    auto valid=[](const void*,size_t){return true;};
    for (const auto& profile:profiles) {
        for (auto e:entries) memcpy(image+(profile.*e.rva),e.signature,sizeof(e.signature)-1);
        assert(matchesBuild(image,profile.timestamp,profile.size,valid)==&profile);
        assert(!matchesBuild(image,profile.timestamp+1,profile.size,valid));
        assert(!matchesBuild(image,profile.timestamp,profile.size-1,valid));
        for (auto e:entries) {
            image[profile.*e.rva]^=1;
            assert(!matchesBuild(image,profile.timestamp,profile.size,valid));
            image[profile.*e.rva]^=1;
        }
    }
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
