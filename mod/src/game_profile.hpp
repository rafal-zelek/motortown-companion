#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// Motor Town, Steam 27589408 and 27623177, UE 5.5.4, Win64. All offsets are in bytes.
// RVAs are relative to the loaded EXE. Validate the entire profile together.
namespace mt {
using Byte = unsigned char;
struct Profile {
    uint32_t timestamp, size;
    uintptr_t add, clear, init, set;
    const char* steamBuild;
};
constexpr Profile profiles[] = {
    {0x28164b43, 0x0b045000, 0x5dc7df0, 0x5dcf230, 0x18fd820, 0x5de9d90, "27589408"},
    {0x80c3b4db, 0x0b047000, 0x5dc8fa0, 0x5dd03e0, 0x18fe860, 0x5deaf60, "27623177"},
};
struct Entry { uintptr_t Profile::*rva; char signature[13]; };
constexpr Entry entries[] = {
    {&Profile::add,"\x48\x89\x74\x24\x10\x57\x48\x81\xec\x80\x00\x00"},
    {&Profile::clear,"\x40\x55\x53\x56\x57\x41\x54\x41\x56\x41\x57\x48"},
    {&Profile::init,"\x40\x53\x48\x83\xec\x20\x48\x8b\xd9\xe8\xb2\x71"},
    {&Profile::set,"\x48\x89\x6c\x24\x18\x48\x89\x74\x24\x20\x57\x48"},
};

template<class Readable>
inline const Profile* matchesBuild(Byte* base, uint32_t timestamp, uint32_t size, Readable readable) {
    for (const auto& profile:profiles) {
        if (timestamp!=profile.timestamp || size!=profile.size) continue;
        for (const auto& entry:entries) {
            constexpr size_t length=sizeof(entry.signature)-1;
            const auto rva=profile.*entry.rva;
            if (rva>size-length || !readable(base+rva,length) ||
                memcmp(base+rva,entry.signature,length)) return nullptr;
        }
        return &profile;
    }
    return nullptr;
}

namespace controller {
constexpr size_t state=0x2b8, navigation=0x1110, bytes=navigation+8;
}
namespace playerState {
constexpr size_t marker=0x3f0, bytes=marker+24;
}
namespace navigation {
constexpr size_t owner=0x58, slots=0x60, count=0x68, capacity=0x6c, bytes=0x78;
}
namespace destination {
constexpr size_t enabled=0x04, position=0x20, points=0x58;
constexpr size_t count=0x60, capacity=0x64, lengthCm=0x68;
}
namespace point {
constexpr size_t position=0x10, nodeId=0x58;
}
constexpr int slotCount=90, firstManual=79, maxReplace=10;
constexpr int stride=0xb8, pointStride=0x80, maxPoints=7812;
constexpr int minX=-1280000, maxX=920000, minY=-320000, maxY=1880000, maxAltitude=100000;
constexpr int textReleaseIndex=2;
static_assert(firstManual+maxReplace<=slotCount && slotCount<=256);
static_assert(point::nodeId+4<=pointStride && destination::lengthCm+4<=stride);

// Native waypoint call ABI. Keep the checks independent of the C++ layout.
struct Args {
    int type,pad;
    double from[3], to[3];
    void* actor;
    Byte route,other,extra,gap[5];
    void* text;
    int flags,reserved;
    Byte adjust,padding[7];
};
static_assert(sizeof(Args)==96 && offsetof(Args,to)==32 &&
              offsetof(Args,text)==72 && offsetof(Args,adjust)==88);
} // namespace mt
