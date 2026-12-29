#include <windows.h>
#include <cstdio>
#include <cstdint>

// Lua 5.4 lua_CFunction ABI. No Lua heap, userdata, game address or SDK pointers cross this boundary.
struct lua_State;
#ifndef BUILD_ID
#error "Build through build.sh to include the telemetry module identity"
#endif

namespace {
constexpr wchar_t root[] = L"Z:\\runtime\\production-export\\";
struct Totals {
    uint64_t observed = 0;
    unsigned sites = 0;
    unsigned recipes = 0;
    unsigned slots = 0;
    unsigned inProgress = 0;
};

bool read_frame(unsigned index, Totals& frame) {
    wchar_t path[MAX_PATH];
    swprintf(path, MAX_PATH, L"%lsproduction-%u.tsv", root, index);
    FILE* file = _wfopen(path, L"rb");
    if (!file) return false;
    char line[16384];
    bool complete = false;
    unsigned lines = 0;
    while (lines++ < 25000 && fgets(line, sizeof(line), file)) {
        if (!strchr(line, '\n') || complete) { complete = false; break; }
        if (lines == 1) {
            unsigned long long at = 0;
            if (sscanf(line, "time\t%llu", &at) != 1) break;
            frame.observed = at;
        } else if (strncmp(line, "site\t", 5) == 0) {
            ++frame.sites;
        } else if (strncmp(line, "config\t", 7) == 0) {
            ++frame.recipes;
        } else if (strncmp(line, "status\t", 7) == 0) {
            double progress = 0;
            if (sscanf(line, "status\t%*32[0-9A-Fa-f]\t%*u\t%lf", &progress) != 1) break;
            ++frame.slots;
            if (progress > 0 && progress < 1) ++frame.inProgress;
        } else if (strncmp(line, "end\t", 4) == 0) {
            complete = true;
        } else {
            break;
        }
    }
    const bool success = complete && feof(file) && !ferror(file) && frame.sites > 0 && frame.observed > 0;
    fclose(file);
    return success;
}

void publish(const Totals& stats) {
    constexpr wchar_t temp[] = L"Z:\\runtime\\production-export\\native-sample.tmp";
    constexpr wchar_t output[] = L"Z:\\runtime\\production-export\\native-sample.json";
    FILE* file = _wfopen(temp, L"wb");
    if (!file) return;
    const int written = fprintf(file, "{\"schema\":1,\"build\":\"" BUILD_ID "\",\"processId\":%lu,"
        "\"observedAt\":%llu,\"siteCount\":%u,\"recipeCount\":%u,\"reportedSlots\":%u,\"inProgressSlots\":%u}\n",
        GetCurrentProcessId(), static_cast<unsigned long long>(stats.observed), stats.sites,
        stats.recipes, stats.slots, stats.inProgress);
    if (fclose(file) == 0 && written > 0) MoveFileExW(temp, output, MOVEFILE_REPLACE_EXISTING);
}
}

extern "C" __declspec(dllexport) int mt_production_sample(lua_State*) {
    Totals a, b;
    const bool first = read_frame(0, a);
    const bool second = read_frame(1, b);
    if (first || second) publish(first && (!second || a.observed >= b.observed) ? a : b);
    return 0;
}
