#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// Motor Town, Steam 27589408, UE 5.5.4, Win64. All offsets are in bytes.
// RVAs are relative to the loaded EXE. Validate the entire profile together.
namespace mt {
using Byte = unsigned char;
constexpr uint32_t peTimestamp=0x28164b43, imageSize=0x0b045000;
struct Entry { uintptr_t rva; char signature[13]; };
constexpr Entry addEntry{0x5dc7df0,"\x48\x89\x74\x24\x10\x57\x48\x81\xec\x80\x00\x00"};
constexpr Entry clearEntry{0x5dcf230,"\x40\x55\x53\x56\x57\x41\x54\x41\x56\x41\x57\x48"};
constexpr Entry initEntry{0x18fd820,"\x40\x53\x48\x83\xec\x20\x48\x8b\xd9\xe8\xb2\x71"};
constexpr Entry setEntry{0x5de9d90,"\x48\x89\x6c\x24\x18\x48\x89\x74\x24\x20\x57\x48"};

template<class Readable>
inline bool matchesBuild(Byte* base, uint32_t timestamp, uint32_t size, Readable readable) {
    if (timestamp!=peTimestamp || size!=imageSize) return false;
    constexpr Entry entries[]={addEntry,clearEntry,initEntry,setEntry};
    for (const auto& entry:entries) {
        constexpr size_t length=sizeof(entry.signature)-1;
        if (entry.rva>imageSize-length || !readable(base+entry.rva,length) ||
            memcmp(base+entry.rva,entry.signature,length)) return false;
    }
    return true;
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
