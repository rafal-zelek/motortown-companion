#pragma once
#include "game_profile.hpp"
#include <math.h>
#include <stdio.h>

namespace mt {
using Readable = bool (*)(const void*, size_t);
struct Position { double x, y, z; };
static_assert(sizeof(void*)==8 && sizeof(Position)==24);

template<class T> T get(const Byte* p, size_t offset) {
    T value;
    memcpy(&value, p+offset, sizeof value);
    return value;
}
inline bool inWorld(Position p) {
    return p.x>=minX && p.x<maxX && p.y>=minY && p.y<maxY &&
           p.z>=-maxAltitude && p.z<=maxAltitude;
}
struct View {
    Byte* records;
    Position marker;
    int manualCount;
};
inline const char* inspect(Byte* nav, Byte* pc, Readable readable, View& view, const Layout& layout={}) {
    if (!readable(nav,navigation::bytes) || !readable(pc,layout.navigation+8) || !readable(pc,layout.state+8) ||
        get<Byte*>(nav,navigation::owner)!=pc || get<Byte*>(pc,layout.navigation)!=nav ||
        get<int32_t>(nav,navigation::count)!=slotCount || get<int32_t>(nav,navigation::capacity)<slotCount)
        return "bad-nav";
    Byte* state=get<Byte*>(pc,layout.state);
    if (!readable(state,layout.marker+sizeof(Position))) return "bad-player-state";
    view.marker=get<Position>(state,layout.marker);
    view.records=get<Byte*>(nav,navigation::slots);
    if (!readable(view.records,slotCount*stride)) return "bad-slots";
    view.manualCount=0;
    for (int i=firstManual;i<slotCount;i++) {
        Byte active=view.records[i*stride+destination::enabled];
        if (active>1 || (active && i!=firstManual+view.manualCount)) return "bad-queue";
        view.manualCount+=active;
    }
    return nullptr;
}
inline void xyz(FILE* out, Position p) {
    fprintf(out,"[%.6f,%.6f,%.6f]",p.x,p.y,p.z);
}
struct Route {
    Position dest;
    const Byte* data;
    int count;
    double metres;
    bool enabled;
};
inline bool route(const Byte* d, Readable readable, Route& r) {
    int count=get<int32_t>(d,destination::count),cap=get<int32_t>(d,destination::capacity);
    if (count<2 || count>cap || cap>maxPoints) return false;
    r={get<Position>(d,destination::position),get<Byte*>(d,destination::points),count,get<float>(d,destination::lengthCm)/100.0,d[destination::enabled]==1};
    if (!inWorld(r.dest) || !isfinite(r.metres) || r.metres<0 ||
        !readable(r.data,pointStride*count)) return false;
    double total=0;
    Position prev={};
    for (int i=0;i<count;i++) {
        auto p=get<Position>(r.data+i*pointStride,point::position);
        if (!inWorld(p)) return false;
        if (i) {
            double x=p.x-prev.x,y=p.y-prev.y,z=p.z-prev.z;
            total+=sqrt(x*x+y*y+z*z);
        }
        prev=p;
    }
    total/=100.0;
    return fabs(total-r.metres)<fmax(0.1,total*0.00001);
}
inline bool serialize(FILE* out, const View& view, Readable readable) {
    Route routes[slotCount]={};
    fputs("{\"manual_cm\":",out);
    auto m=view.marker;
    if (inWorld(m) && (m.x || m.y || m.z)) xyz(out,m);
    else fputs("null",out);
    fputs(",\"nav_candidates\":[",out);
    bool comma=false;
    for (int i=0;i<slotCount;i++) {
        Route candidate{};
        if (!route(view.records+i*stride,readable,candidate)) continue;
        routes[i]=candidate;
        fprintf(out,"%s{\"slot\":%d,\"enabled\":%s,\"xyz\":",comma?",":"",i,candidate.enabled?"true":"false");
        xyz(out,candidate.dest);
        fputc('}',out);
        comma=true;
    }
    fputs("],\"routes\":[",out);
    comma=false;
    for (int i=0;i<slotCount;i++) {
        const auto& r=routes[i];
        if (!r.data) continue;
        fprintf(out,"%s{\"slot\":%d,\"native_m\":%.6f,\"destination_cm\":",comma?",":"",i,r.metres);
        xyz(out,r.dest);
        fputs(",\"points_cm\":[",out);
        for (int j=0;j<r.count;j++) {
            if (j) fputc(',',out);
            xyz(out,get<Position>(r.data+j*pointStride,point::position));
        }
        fputs("],\"node_ids\":[",out);
        for (int j=0;j<r.count;j++)
            fprintf(out,"%s%d",j?",":"",get<int32_t>(r.data+j*pointStride,point::nodeId));
        fputs("]}",out);
        comma=true;
    }
    fputs("]}",out);
    return !ferror(out);
}
} // namespace mt
