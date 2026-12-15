// Optional independent trace. Count Z80 reads of the candidate regions.
#include <stdio.h>
static unsigned reads[1048576];
#define TRACE_BANK(a) (++reads[(a)])
#include "../audio/player.c"
int main(int argc,char **argv){
    if(argc!=2)return 2;
    FILE *f=fopen(argv[1],"rb");
    if(!f || fread(rom,1,sizeof rom,f)!=sizeof rom)return 2;
    fclose(f);
    const int cases[][6]={
        // bank, code, skipped start, length, operand to redirect, new target
        {0,9,0xe2873,1,0xe2871,0xe286d},
        {0,11,0xe3170,101,0xe316e,0xe316a},
        {0,12,0xe3514,3,0xe3513,0},
        {1,6,0xea4cc,9,0xea4ca,0xea4c6}
    };
    int errors=0;
    for(int i=0;i<4;i++){
        const int *c=cases[i];
        unsigned char lo=rom[c[4]],hi=rom[c[4]+1];
        for(int variant=0;variant<2;variant++){
            if(variant){
                if(c[5]){
                    rom[c[4]]=c[5]&255;
                    rom[c[4]+1]=128|((c[5]>>8)&127);
                }else rom[c[4]]=0xed;
            }
            memset(reads,0,sizeof reads);
            play(c[0],c[1]);
            for(int j=0;j<1200;j++)render(4096);
            int hits=0;
            for(int k=0;k<c[3];k++)hits+=reads[c[2]+k]>0;
            printf("%05X %s %d/%d bytes read\n",c[2],variant?"redirected":"stock",hits,c[3]);
            if(hits!=(variant?c[3]:0)){
                errors++;
                for(int k=0;k<c[3];k++)if(!reads[c[2]+k])printf("skipped %x ",c[2]+k);
                puts("");
            }
            fflush(stdout);
        }
        rom[c[4]]=lo;rom[c[4]+1]=hi;
    }
    return errors;
}
