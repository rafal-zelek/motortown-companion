// Tests of src/scan.hpp. Without arguments: a made-up exe image, no game file.
// scan <patterns.txt> <exe>: scans a real exe as the mod does in the game and
// prints "add=0x.. clear=0x.. init=0x.. set=0x.. ms=..", then checks that one
// changed byte in each function is a miss.
#include "../src/scan.hpp"
#include <assert.h>
#include <algorithm>
#include <chrono>
#include <string>
#include <vector>

using namespace mt;
template<class T> static void put(std::vector<Byte>& image, size_t at, T value) {
    memcpy(&image[at],&value,sizeof value);
}
static const char* parse(const std::string& text, Patterns& patterns) {
    return parsePatterns(text.data(),text.size(),patterns);
}

constexpr size_t imageBytes=0x20000, text=0x1000, textBytes=0x10000, table=0x18000;
struct Body { size_t at, length; };
// The four bodies in the made-up code, in the order of functionNames.
constexpr Body bodies[functionCount]={{0x1200,40},{0x3000,300},{0x5a10,64},{0x9000,120}};
constexpr size_t masked[]={9,10,11,12,30,31,32,33}; // relocated operands in every body

static void functions(std::vector<Byte>& image, std::vector<uint32_t> starts) {
    std::sort(starts.begin(),starts.end());
    put<uint32_t>(image,0x80+24+112+3*8+4,uint32_t(starts.size()*12));
    for (size_t i=0;i<starts.size();++i) {
        put<uint32_t>(image,table+12*i,starts[i]);
        put<uint32_t>(image,table+12*i+4,starts[i]+16);
    }
}
static std::vector<uint32_t> ownStarts() {
    std::vector<uint32_t> starts{0x1000,0x2000,0xf000};
    for (auto b:bodies) starts.push_back(uint32_t(b.at));
    return starts;
}
static std::vector<Byte> makeImage() {
    std::vector<Byte> image(imageBytes);
    put<uint16_t>(image,0,0x5a4d);
    put<uint32_t>(image,0x3c,0x80);
    put<uint32_t>(image,0x80,0x4550);
    put<uint16_t>(image,0x80+6,2);
    put<uint16_t>(image,0x80+20,240);
    size_t optional=0x80+24;
    put<uint16_t>(image,optional,0x20b);
    put<uint32_t>(image,optional+56,uint32_t(imageBytes));
    put<uint32_t>(image,optional+112+3*8,uint32_t(table));
    size_t section=optional+240;
    memcpy(&image[section],".text",5);
    put<uint32_t>(image,section+8,uint32_t(textBytes));
    put<uint32_t>(image,section+12,uint32_t(text));
    memcpy(&image[section+40],".pdata",6);
    put<uint32_t>(image,section+40+8,0x1000);
    put<uint32_t>(image,section+40+12,uint32_t(table));
    uint32_t seed=12345;
    for (size_t i=0;i<textBytes;++i) {
        seed=seed*1664525+1013904223;
        image[text+i]=Byte(seed>>24);
    }
    functions(image,ownStarts());
    return image;
}
static std::string line(const std::vector<Byte>& image, int f, bool mask=true) {
    std::string out=std::string(functionNames[f])+" 27623177 "+std::to_string(bodies[f].length)+" ";
    char pair[3];
    for (size_t i=0;i<bodies[f].length;++i) {
        bool any=mask && std::find(std::begin(masked),std::end(masked),i)!=std::end(masked);
        snprintf(pair,sizeof pair,"%02x",image[bodies[f].at+i]);
        out+=any?"??":pair;
    }
    return out+"\n";
}
static void madeUp() {
    auto image=makeImage();
    const std::string head="# made up\nmtnav-patterns 1\n";
    std::string file=head;
    for (int f=0;f<functionCount;++f) file+=line(image,f);
    Patterns patterns;
    uintptr_t rva[functionCount]{};
    auto find=[&] { return locate(image.data(),image.size(),patterns,rva); };
    assert(!parse(file,patterns) && patterns.count==functionCount);
    assert(!find());
    for (int f=0;f<functionCount;++f) assert(rva[f]==bodies[f].at);

    // A relocated operand may differ; any other byte may not.
    image[bodies[clearIndex].at+masked[2]]^=0xff;
    assert(!find());
    image[bodies[clearIndex].at+200]^=1;
    assert(!strcmp(find(),"pattern-miss-clear"));
    image[bodies[clearIndex].at+200]^=1;
    image[bodies[initIndex].at]^=1;
    assert(!strcmp(find(),"pattern-miss-init"));
    image[bodies[initIndex].at]^=1;
    assert(!find());

    // The same bytes a second time: ignored in the middle of other code,
    // ambiguous where the exe says a function starts.
    const size_t copy=0xc000;
    memcpy(&image[copy],&image[bodies[setIndex].at],bodies[setIndex].length);
    assert(!find() && rva[setIndex]==bodies[setIndex].at);
    auto starts=ownStarts();
    starts.push_back(uint32_t(copy));
    functions(image,starts);
    assert(!strcmp(find(),"pattern-ambiguous-set"));
    // The body without its function start is no place either.
    starts=ownStarts();
    starts.erase(std::find(starts.begin(),starts.end(),uint32_t(bodies[addIndex].at)));
    functions(image,starts);
    assert(!strcmp(find(),"pattern-miss-add"));
    functions(image,ownStarts());

    // Several bodies of one function: an older one that is not in this exe, then this one.
    auto older=image;
    older[bodies[addIndex].at+5]^=0x40;
    assert(!parse(head+line(older,addIndex)+file.substr(head.size()),patterns) && patterns.count==functionCount+1);
    assert(!find() && rva[addIndex]==bodies[addIndex].at);
    assert(!parse(file,patterns));

    // A body at the very end of the code and one cut off by it.
    auto edge=makeImage();
    memcpy(&edge[text+textBytes-bodies[initIndex].length],&image[bodies[initIndex].at],bodies[initIndex].length);
    memset(&edge[bodies[initIndex].at],0,bodies[initIndex].length);
    starts=ownStarts();
    starts.push_back(uint32_t(text+textBytes-bodies[initIndex].length));
    functions(edge,starts);
    assert(!locate(edge.data(),edge.size(),patterns,rva) && rva[initIndex]==text+textBytes-bodies[initIndex].length);

    // Files the library refuses.
    const std::string bad[]={
        "",
        file.substr(head.size()),                                  // no first line
        "mtnav-patterns 2\n"+file.substr(head.size()),             // another format
        head+line(image,addIndex)+line(image,clearIndex)+line(image,initIndex), // a function without a pattern
        file+"other 27623177 8 0011223344556677\n",                // an unknown function
        file+"add 27623177 9 0011223344556677\n",                  // length and body disagree
        file+"add 27623177 8 00112233445566zz\n",                  // not hex
        file+"add 27623177 8 ??11223344556677\n",                  // starts with any byte
        file+"add 27623177 12 0011??223344??556677??88\n",         // no 8 fixed bytes in a row
        file+"add x 8 0011223344556677\n",                         // build is no number
    };
    for (const auto& text:bad) assert(!strcmp(parse(text,patterns),"patterns-malformed"));
    std::string many=file;
    for (int i=0;i<maxPatterns;++i) many+=line(image,addIndex);
    assert(!strcmp(parse(many,patterns),"patterns-malformed"));
    assert(!parse(file,patterns));

    auto broken=image;
    broken[0]=0;
    assert(!strcmp(locate(broken.data(),broken.size(),patterns,rva),"bad-image"));
    broken=image;
    put<uint32_t>(broken,0x80+24+112+3*8+4,0);
    assert(!strcmp(locate(broken.data(),broken.size(),patterns,rva),"bad-image"));
    assert(!strcmp(locate(image.data(),0x800,patterns,rva),"bad-image"));
    puts("Pattern file and scan rules OK");
}
static std::vector<char> readFile(const char* path) {
    FILE* f=fopen(path,"rb");
    if (!f) { fprintf(stderr,"cannot read %s\n",path); exit(2); }
    fseek(f,0,SEEK_END);
    std::vector<char> data(size_t(ftell(f)));
    rewind(f);
    if (fread(data.data(),1,data.size(),f)!=data.size()) exit(2);
    fclose(f);
    return data;
}
static int real(const char* patternFile, const char* exe) {
    auto text=readFile(patternFile);
    Patterns patterns;
    if (const char* problem=parsePatterns(text.data(),text.size(),patterns)) { puts(problem); return 1; }
    auto raw=readFile(exe);
    auto u32=[&](size_t at) { uint32_t v; memcpy(&v,&raw[at],4); return v; };
    auto u16=[&](size_t at) { uint16_t v; memcpy(&v,&raw[at],2); return v; };
    // The sections where the loader puts them.
    size_t pe=u32(0x3c),section=pe+24+u16(pe+20);
    std::vector<Byte> image(u32(pe+24+56));
    memcpy(image.data(),raw.data(),u32(pe+24+60));
    for (int i=0;i<u16(pe+6);++i,section+=40)
        memcpy(&image[u32(section+12)],&raw[u32(section+20)],std::min(u32(section+8),u32(section+16)));
    uintptr_t rva[functionCount]{};
    double best=1e9;
    const char* problem=nullptr;
    for (int i=0;i<5;++i) {
        auto start=std::chrono::steady_clock::now();
        problem=locate(image.data(),image.size(),patterns,rva);
        best=std::min(best,std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count());
    }
    if (problem) { puts(problem); return 1; }
    printf("add=%#zx clear=%#zx init=%#zx set=%#zx ms=%.1f\n",size_t(rva[0]),size_t(rva[1]),size_t(rva[2]),size_t(rva[3]),best);
    for (int f=0;f<functionCount;++f) {
        uintptr_t again[functionCount]{};
        image[rva[f]+1]^=1;
        assert(!strcmp(locate(image.data(),image.size(),patterns,again),missing[f]));
        image[rva[f]+1]^=1;
    }
    return 0;
}
int main(int argc, char** argv) {
    if (argc==3) return real(argv[1],argv[2]);
    madeUp();
}
