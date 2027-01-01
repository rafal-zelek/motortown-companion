// Written by mod/tools/game_profile.py from mod/tools/game_builds.json. Do not edit.
// Game builds (Steam): 27589408, 27623177, 27713750. Inputs: MotorTown-Win64-Shipping.exe of each build,
// named by SHA-256 below. After a game update: the head of that script.
// Included by game_profile.hpp, after the types it uses.
#pragma once

namespace mt {
// The tested builds, by PE timestamp and image size.
constexpr Profile profiles[] = {
    // exe SHA-256 692521dc247bbfe3a18f2a4ba285a4879b65f37e141e98120769f48937eaa478
    {0x28164b43, 0x0b045000, "27589408"},
    // exe SHA-256 61874400cacab743400d21cdc7f20afc8f8161a3ebff1a76e75550a14680acb6
    {0x80c3b4db, 0x0b047000, "27623177"},
    // exe SHA-256 976a7eb8f5d031a532464a4af06200bc8051a4c5d4be042277fe7e0f03cf9404
    {0x7a7fcdfa, 0x0b049000, "27713750"},
};
// Offsets of UPROPERTY fields, read from the reflection tables of the exe.
namespace reflected {
constexpr size_t controllerState=0x2b8; // PlayerState
constexpr size_t controllerNavigation=0x1110; // Navigation
constexpr size_t playerStateMarker=0x3f0; // CustomDestinationAbsoluteLocation
}
} // namespace mt
