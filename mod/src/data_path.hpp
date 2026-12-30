#pragma once
#include <wchar.h>

namespace mt {
// Federation installs this library as <game>/mtmod/mods/<id>/native/MTNav.dll
// and gives the mod <game>/mtmod/data/<id>/ for the files it writes. Rewrites
// the library's path, in place, into the path of one such file.
inline bool dataPath(wchar_t* path, size_t capacity, const wchar_t* name) {
    wchar_t* separators[4]{}; // before the file name, "native", <id> and "mods"
    int found=0;
    for (size_t i=wcslen(path); i-- && found<4;)
        if (path[i]==L'\\' || path[i]==L'/') separators[found++]=path+i;
    if (found<4 || separators[1]-separators[2]<2 || separators[2]-separators[3]!=5 ||
        wcsncmp(separators[3]+1,L"mods",4)) return false;
    wchar_t id[128]{};
    const size_t idLength=separators[1]-separators[2]-1;
    if (idLength>=128) return false;
    wmemcpy(id,separators[2]+1,idLength);
    const size_t root=separators[3]+1-path;
    if (root+5+idLength+1+wcslen(name)+1>capacity) return false;
    wchar_t* out=path+root;
    wmemcpy(out,L"data\\",5);
    out+=5;
    wmemcpy(out,id,idLength);
    out+=idLength;
    *out++=L'\\';
    wcscpy(out,name);
    return true;
}
} // namespace mt
