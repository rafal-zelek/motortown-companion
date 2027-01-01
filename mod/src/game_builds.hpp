// Written by mod/tools/game_profile.py from mod/tools/game_builds.json. Do not edit.
// Game builds (Steam): 27589408, 27623177, 27713750. Inputs: MotorTown-Win64-Shipping.exe of each build,
// named by SHA-256 below. After a game update: the head of that script.
// Included by game_profile.hpp, after the types it uses.
#pragma once

namespace mt {
constexpr Profile profiles[] = {
    // Steam 27589408, exe SHA-256 692521dc247bbfe3a18f2a4ba285a4879b65f37e141e98120769f48937eaa478
    {0x28164b43, 0x0b045000, "27589408",
     {0x5dc7df0,"\x48\x89\x74\x24\x10\x57\x48\x81\xec\x80\x00\x00"},
     {0x5dcf230,"\x40\x55\x53\x56\x57\x41\x54\x41\x56\x41\x57\x48"},
     {0x18fd820,"\x40\x53\x48\x83\xec\x20\x48\x8b\xd9\xe8\xb2\x71"},
     {0x5de9d90,"\x48\x89\x6c\x24\x18\x48\x89\x74\x24\x20\x57\x48"}},
    // Steam 27623177, exe SHA-256 61874400cacab743400d21cdc7f20afc8f8161a3ebff1a76e75550a14680acb6
    {0x80c3b4db, 0x0b047000, "27623177",
     {0x5dc8fa0,"\x48\x89\x74\x24\x10\x57\x48\x81\xec\x80\x00\x00"},
     {0x5dd03e0,"\x40\x55\x53\x56\x57\x41\x54\x41\x56\x41\x57\x48"},
     {0x18fe860,"\x40\x53\x48\x83\xec\x20\x48\x8b\xd9\xe8\xb2\x71"},
     {0x5deaf60,"\x48\x89\x6c\x24\x18\x48\x89\x74\x24\x20\x57\x48"}},
    // Steam 27713750, exe SHA-256 976a7eb8f5d031a532464a4af06200bc8051a4c5d4be042277fe7e0f03cf9404
    {0x7a7fcdfa, 0x0b049000, "27713750",
     {0x5dc9f30,"\x48\x89\x74\x24\x10\x57\x48\x81\xec\x80\x00\x00"},
     {0x5dd1370,"\x40\x55\x53\x56\x57\x41\x54\x41\x56\x41\x57\x48"},
     {0x18feba0,"\x40\x53\x48\x83\xec\x20\x48\x8b\xd9\xe8\xb2\x71"},
     {0x5debef0,"\x48\x89\x6c\x24\x18\x48\x89\x74\x24\x20\x57\x48"}},
};
// Offsets of UPROPERTY fields, read from the reflection tables of the exe.
namespace reflected {
constexpr size_t controllerState=0x2b8; // PlayerState
constexpr size_t controllerNavigation=0x1110; // Navigation
constexpr size_t playerStateMarker=0x3f0; // CustomDestinationAbsoluteLocation
}
} // namespace mt
