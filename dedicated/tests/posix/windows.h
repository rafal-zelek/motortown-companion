// POSIX-only file and PID adapter for running production.cpp inside a native
// Lua 5.4 test process. Release builds always include the real Windows header.
#pragma once
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cwchar>
#include <string>
#include <unistd.h>

#define MAX_PATH 260
#define MOVEFILE_REPLACE_EXISTING 1
#define __declspec(value) __attribute__((visibility("default")))

inline std::string test_path(const wchar_t* path) {
    std::wstring name(path);
    const std::wstring prefix = L"Z:\\runtime\\";
    if (name.compare(0, prefix.size(), prefix) != 0) std::abort();
    name.erase(0, prefix.size());
    std::replace(name.begin(), name.end(), L'\\', L'/');
    return std::string(std::getenv("MT_TEST_RUNTIME")) + "/" + std::string(name.begin(), name.end());
}
inline FILE* _wfopen(const wchar_t* path, const wchar_t* mode) {
    return std::fopen(test_path(path).c_str(), std::wcscmp(mode, L"rb") == 0 ? "rb" : "wb");
}
inline unsigned long GetCurrentProcessId() { return static_cast<unsigned long>(getpid()); }
inline int MoveFileExW(const wchar_t* from, const wchar_t* to, int) {
    return std::rename(test_path(from).c_str(), test_path(to).c_str()) == 0;
}
