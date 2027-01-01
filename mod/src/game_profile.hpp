#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// Motor Town on Steam, UE 5.5.4, Win64. All offsets are in bytes.
namespace mt {
using Byte = unsigned char;
// A build the mod was tested on. It only names the game in status.json: the
// functions are found by scan.hpp in any exe.
struct Profile {
    uint32_t timestamp, size;
    const char* steamBuild;
};
} // namespace mt
// The tested builds and the reflected offsets: tools/game_profile.py.
#include "game_builds.hpp"

namespace mt {
// "27713750" for a tested exe, "unknown-<PE timestamp>" for any other.
inline void buildLabel(uint32_t timestamp, uint32_t size, char label[24]) {
    for (const auto& profile:profiles)
        if (timestamp==profile.timestamp && size==profile.size) {
            strcpy(label,profile.steamBuild);
            return;
        }
    constexpr char digits[]="0123456789abcdef";
    strcpy(label,"unknown-");
    for (int i=0;i<8;++i) label[8+i]=digits[timestamp>>(28-4*i)&15];
    label[16]=0;
}

// controller:: and playerState:: are UPROPERTY offsets: main.lua reads them from
// the game's reflection and passes them in; these are the values of the tested
// builds, used when it cannot. The rest was measured in build 27589408 and is
// not reflected. The four functions use it, and they are found only while their
// bodies are unchanged.
namespace controller {
constexpr size_t state=reflected::controllerState, navigation=reflected::controllerNavigation, bytes=navigation+8;
}
namespace playerState {
constexpr size_t marker=reflected::playerStateMarker, bytes=marker+24;
}
struct Layout {
    size_t state=controller::state, navigation=controller::navigation, marker=playerState::marker;
    // Offsets as main.lua read them; 0 keeps the built-in one. False for a value no object has.
    bool set(size_t stateOffset, size_t navigationOffset, size_t markerOffset) {
        size_t given[]={stateOffset,navigationOffset,markerOffset};
        size_t* fields[]={&state,&navigation,&marker};
        for (int i=0;i<3;++i) {
            if (given[i]%8 || given[i]>0x10000) return false;
            if (given[i]) *fields[i]=given[i];
        }
        return true;
    }
};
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
