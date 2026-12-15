// Cartridge sound test. Only emulate the audio bus, never the main CPU.
#define CHIPS_IMPL
#define CHIPS_ASSERT(c) ((void)0)
#include "z80.h"
#include "ym3438.h"
#define API __attribute__((visibility("default")))

#ifndef TRACE_BANK
void *memset(void *dst,int c,size_t n){
    uint8_t *p=dst;
    while(n--) *p++=c;
    return dst;
}
#endif
static z80_t cpu;
static ym3438_t fm;
static uint64_t pins;
static uint8_t ram[8192],rom[1048576];
static int bank,clockDebt;
static float samples[8192], prev[2], filter[2];
static struct {
    int latch,period[4],count[4],volume[4],sign[4],noise,tick;
} psg;
static void psgWrite(int data){
    if (data&128) psg.latch=data>>4&7;
    int i=psg.latch>>1;
    if (psg.latch&1) psg.volume[i]=data&15;
    else if(i==3) {psg.period[3]=data&7;psg.noise=0x8000;}
    else if(data&128) psg.period[i]=(psg.period[i]&1008)|(data&15);
    else psg.period[i]=(psg.period[i]&15)|((data&63)<<4);
}
static void tick(){
    pins=z80_tick(&cpu,pins);
    if(pins & Z80_MREQ){
        int a=Z80_GET_ADDR(pins);
        if(pins & Z80_RD){
#ifdef TRACE_FETCH
            if (pins & Z80_M1) TRACE_FETCH(a);
#endif
#ifdef TRACE_BANK
            if(a>=0x8000) TRACE_BANK((bank&31)*32768+(a&32767));
#endif
            int d=a<0x4000?ram[a&8191]:a<0x6000?OPN2_Read(&fm,a&3):a>=0x8000?rom[(bank&31)*32768+(a&32767)]:255;
            Z80_SET_DATA(pins,d);
        }else if(pins & Z80_WR){
            int d=Z80_GET_DATA(pins);
            if(a<0x4000) ram[a&8191]=d;
            else if(a<0x6000) OPN2_Write(&fm,a&3,d);
            else if(a==0x6000) bank=(bank>>1)|((d&1)<<8);
            else if(a==0x7f11) psgWrite(d);
        }
    }
    if(++psg.tick==16){
        psg.tick=0;
        for(int i=0;i<4;i++) if(--psg.count[i]<=0){
            int p=psg.period[i];
            if(i==3){
                int f=(psg.noise ^ ((p&4)?(psg.noise>>3):0))&1;
                psg.noise=(psg.noise>>1)|(f<<15);
                psg.sign[3]=psg.noise&1;
                p=((p&3)==3)?psg.period[2]*2:32<<(p&3);
            } else psg.sign[i]^=1;
            psg.count[i]=p?p:1;
        }
    }
}
API float *render(int n){
    const int vol[]={660,524,416,331,263,209,166,132,105,83,66,52,42,33,26,0};
    for(int s=0;s<n && s<4096;s++){
        int sum[2]={0};
        for(int i=0;i<24;i++){
            // 42 master clocks per FM step, 15 per Z80 T-state.
            clockDebt+=42;
            while(clockDebt>=15){tick();clockDebt-=15;}
            int16_t out[2];
            OPN2_Clock(&fm,out);
            sum[0]+=out[0];sum[1]+=out[1];
        }
        int tone=0;
        for(int i=0;i<4;i++) tone+=(psg.sign[i]?1:-1)*vol[psg.volume[i]];
        for(int j=0;j<2;j++){
            float v=(sum[j]+tone)/6200.f;
            filter[j]=v-prev[j]+0.998f*filter[j];
            prev[j]=v;
            samples[2*s+j]=filter[j];
        }
    }
    return samples;
}
API uint8_t *cartridge(){return rom;}
API void play(int group,int code){
    pins=z80_init(&cpu);
    OPN2_SetChipType(ym3438_mode_ym2612);
    OPN2_Reset(&fm);
    bank=clockDebt=0;
    memset(&psg,0,sizeof(psg));
    memset(ram,0,sizeof(ram));
    for(int i=0;i<0x121d;i++)ram[i]=rom[0x12b9c+i];
    render(4096);
    int slot=(ram[0x1fe4]&1)?0x1fe0:0x1ffc;
    ram[slot]=0xf0+group;
    ram[slot+1]=code;
}
