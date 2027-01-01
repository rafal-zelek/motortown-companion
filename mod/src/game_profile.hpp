#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// Motor Town on Steam, UE 5.5.4, Win64. All offsets are in bytes. RVAs are
// relative to the loaded EXE. Validate the entire profile together.
namespace mt {
using Byte = unsigned char;
struct Function { uintptr_t rva; char signature[13]; };
struct Profile {
    uint32_t timestamp, size;
    const char* steamBuild;
    Function add, clear, init, set;
};
constexpr Function Profile::*functions[] = {&Profile::add, &Profile::clear, &Profile::init, &Profile::set};
} // namespace mt
// The builds, their addresses and the reflected offsets: tools/game_profile.py.
#include "game_builds.hpp"

namespace mt {
template<class Readable>
inline const Profile* matchesBuild(Byte* base, uint32_t timestamp, uint32_t size, Readable readable) {
    for (const auto& profile:profiles) {
        if (timestamp!=profile.timestamp || size!=profile.size) continue;
        for (auto member:functions) {
            const auto& function=profile.*member;
            constexpr size_t length=sizeof(function.signature)-1;
            if (function.rva>size-length || !readable(base+function.rva,length) ||
                memcmp(base+function.rva,function.signature,length)) return nullptr;
        }
        return &profile;
    }
    return nullptr;
}

// The three reflected offsets are read from the exe. The rest was measured in
// build 27589408 and is not in the reflection tables; tools/game_profile.py
// accepts a new build only while the four functions that use it are unchanged.
namespace controller {
constexpr size_t state=reflected::controllerState, navigation=reflected::controllerNavigation, bytes=navigation+8;
}
namespace playerState {
constexpr size_t marker=reflected::playerStateMarker, bytes=marker+24;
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
