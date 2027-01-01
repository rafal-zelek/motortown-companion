#pragma once
#include "game_profile.hpp"
#include <stdlib.h>

// Finds the four game functions in the loaded exe by their whole bodies.
//
// patterns.txt lies next to the library and is written by tools/game_profile.py:
//
//   mtnav-patterns 1
//   <function> <Steam build it was taken from> <bytes> <hex, ?? = any byte>
//
// One line per pattern, '#' starts a comment line. A function may have several
// lines (an update that changed its body adds one); they are tried in order.
// A pattern counts where it equals the code AND a function starts there by the
// exe's own exception table. Exactly one such place, or the mod stays off.
namespace mt {
constexpr int functionCount=4;
enum {addIndex,clearIndex,initIndex,setIndex};
constexpr const char* functionNames[functionCount]={"add","clear","init","set"};
constexpr const char* missing[functionCount]={
    "pattern-miss-add","pattern-miss-clear","pattern-miss-init","pattern-miss-set"};
constexpr const char* ambiguous[functionCount]={
    "pattern-ambiguous-add","pattern-ambiguous-clear","pattern-ambiguous-init","pattern-ambiguous-set"};
constexpr int maxPatterns=16;
constexpr size_t maxPatternBytes=8192, anchorBytes=8, maxPatternFile=1<<20;

struct Pattern {
    int function;
    size_t length, anchor; // anchor: offset of anchorBytes fixed bytes, the search key
    Byte* bytes;
    Byte* mask;
};
struct Patterns {
    Pattern list[maxPatterns];
    int count;
};

namespace detail {
inline int hexDigit(char c) {
    return c>='0' && c<='9'?c-'0':c>='a' && c<='f'?c-'a'+10:-1;
}
// Reads an unsigned decimal number and the single space after it.
inline bool number(const char*& at, const char* end, size_t limit, size_t& value) {
    value=0;
    const char* start=at;
    for (;at<end && *at>='0' && *at<='9';++at) {
        value=value*10+size_t(*at-'0');
        if (value>limit) return false;
    }
    return at>start && at<end && *at++==' ';
}
inline uint32_t u32(const Byte* p) {
    uint32_t v;
    memcpy(&v,p,4);
    return v;
}
inline uint16_t u16(const Byte* p) {
    uint16_t v;
    memcpy(&v,p,2);
    return v;
}
} // namespace detail

// nullptr, or why the file is refused. The patterns keep pointing into memory
// that is never freed: the file is read once in the life of the process.
inline const char* parsePatterns(const char* text, size_t size, Patterns& out) {
    using namespace detail;
    out.count=0;
    if (!text || !size || size>maxPatternFile) return "patterns-malformed";
    const char* at=text;
    const char* end=text+size;
    bool header=false;
    bool has[functionCount]{};
    while (at<end) {
        const char* line=at;
        while (at<end && *at!='\n') ++at;
        const char* stop=at;
        if (at<end) ++at;
        if (stop>line && stop[-1]=='\r') --stop;
        if (stop==line || *line=='#') continue;
        if (!header) {
            constexpr char first[]="mtnav-patterns 1";
            if (size_t(stop-line)!=sizeof first-1 || memcmp(line,first,sizeof first-1)) return "patterns-malformed";
            header=true;
            continue;
        }
        if (out.count==maxPatterns) return "patterns-malformed";
        Pattern& p=out.list[out.count];
        p.function=-1;
        for (int f=0;f<functionCount;++f) {
            size_t n=strlen(functionNames[f]);
            if (size_t(stop-line)>n && !memcmp(line,functionNames[f],n) && line[n]==' ') {
                p.function=f;
                line+=n+1;
            }
        }
        size_t build=0;
        if (p.function<0 || !number(line,stop,999999999,build) ||
            !number(line,stop,maxPatternBytes,p.length) ||
            p.length<anchorBytes || size_t(stop-line)!=2*p.length) return "patterns-malformed";
        p.bytes=(Byte*)malloc(2*p.length);
        if (!p.bytes) return "patterns-malformed";
        p.mask=p.bytes+p.length;
        size_t run=0,best=0;
        p.anchor=0;
        for (size_t i=0;i<p.length;++i) {
            char a=line[2*i],b=line[2*i+1];
            if (a=='?' && b=='?') {
                p.bytes[i]=0;
                p.mask[i]=0;
                run=0;
                continue;
            }
            int hi=hexDigit(a),lo=hexDigit(b);
            if (hi<0 || lo<0) return "patterns-malformed";
            p.bytes[i]=Byte(hi<<4|lo);
            p.mask[i]=0xff;
            if (++run>best) {
                best=run;
                p.anchor=i+1-run;
            }
        }
        // A function starts with fixed bytes, and the key needs anchorBytes of them in a row.
        if (!p.mask[0] || best<anchorBytes) return "patterns-malformed";
        has[p.function]=true;
        ++out.count;
    }
    for (bool one:has) if (!one) return "patterns-malformed";
    return header?nullptr:"patterns-malformed";
}

// image: the exe as it is loaded, imageBytes readable bytes from its base.
// nullptr and the four RVAs, or why not: "bad-image", "pattern-miss-<function>"
// (no pattern of it has a place), "pattern-ambiguous-<function>" (more than one).
inline const char* locate(const Byte* image, size_t imageBytes, const Patterns& patterns, uintptr_t rva[functionCount]) {
    using namespace detail;
    if (!image || imageBytes<0x1000 || u16(image)!=0x5a4d) return "bad-image";
    size_t pe=u32(image+0x3c);
    if (pe>imageBytes-0x200 || u32(image+pe)!=0x4550 || u16(image+pe+24)!=0x20b) return "bad-image";
    const Byte* optional=image+pe+24;
    size_t sections=u16(image+pe+6);
    const Byte* section=optional+u16(image+pe+20);
    if (size_t(section-image)+40*sections>imageBytes) return "bad-image";
    size_t text=0,textBytes=0;
    for (size_t i=0;i<sections;++i,section+=40)
        if (!memcmp(section,".text\0\0",8)) {
            textBytes=u32(section+8);
            text=u32(section+12);
        }
    // IMAGE_DIRECTORY_ENTRY_EXCEPTION: RUNTIME_FUNCTION {begin, end, unwind}, sorted by begin.
    size_t table=u32(optional+112+3*8),functions=u32(optional+112+3*8+4)/12;
    if (!textBytes || text>imageBytes || textBytes>imageBytes-text || textBytes<anchorBytes ||
        !functions || table>imageBytes || functions*12>imageBytes-table) return "bad-image";
    auto starts=[&](size_t at) {
        size_t low=0,high=functions;
        while (low<high) {
            size_t middle=(low+high)/2;
            uint32_t begin=u32(image+table+12*middle);
            if (begin==at) return true;
            if (begin<at) low=middle+1;
            else high=middle;
        }
        return false;
    };
    // One pass over the code. A position is looked at closer only when its
    // first two bytes start the key of a pattern.
    static Byte starter[65536];
    memset(starter,0,sizeof starter);
    uint64_t key[maxPatterns];
    int hits[maxPatterns]{};
    uintptr_t place[maxPatterns]{};
    for (int k=0;k<patterns.count;++k) {
        const Pattern& p=patterns.list[k];
        memcpy(&key[k],p.bytes+p.anchor,8);
        starter[u16(p.bytes+p.anchor)]=1;
    }
    const Byte* code=image+text;
    for (size_t i=0;i+anchorBytes<=textBytes;++i) {
        if (!starter[u16(code+i)]) continue;
        uint64_t here;
        memcpy(&here,code+i,8);
        for (int k=0;k<patterns.count;++k) {
            const Pattern& p=patterns.list[k];
            if (here!=key[k] || i<p.anchor || p.length>textBytes-(i-p.anchor)) continue;
            const Byte* start=code+i-p.anchor;
            size_t j=0;
            while (j<p.length && !((start[j]^p.bytes[j])&p.mask[j])) ++j;
            if (j<p.length || !starts(size_t(start-image))) continue;
            if (!hits[k]++) place[k]=uintptr_t(start-image);
        }
    }
    for (int f=0;f<functionCount;++f) {
        const char* problem=missing[f];
        for (int k=0;k<patterns.count && problem==missing[f];++k) {
            if (patterns.list[k].function!=f || !hits[k]) continue;
            if (hits[k]>1) return ambiguous[f];
            rva[f]=place[k];
            problem=nullptr;
        }
        if (problem) return problem;
    }
    return nullptr;
}
} // namespace mt
